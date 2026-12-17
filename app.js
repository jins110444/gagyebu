'use strict';
/* =========================================================
   AI 가계부 — 폰 안에서만 동작하는 웹앱
   데이터: 이 기기의 IndexedDB에만 저장
   AI: 사용자가 넣은 Claude API 키로 분류할 문장/사진만 전송
   ========================================================= */
const APP_VERSION = '1.0.0';

/* ---------------- 유틸 ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const won = (n) => (Math.round(n) || 0).toLocaleString('ko-KR') + '원';
function compact(n) {
  n = Math.round(n) || 0;
  const a = Math.abs(n);
  let s;
  if (a >= 100000000) s = (a / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
  else if (a >= 1000000) s = Math.round(a / 10000).toLocaleString('ko-KR') + '만';
  else if (a >= 10000) s = (a / 10000).toFixed(1).replace(/\.0$/, '') + '만';
  else s = a.toLocaleString('ko-KR');
  return (n < 0 ? '-' : '') + s + '원';
}
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => ymd(new Date());
const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const mkey = (s) => s.slice(0, 7);
const curMonth = () => mkey(todayStr());
function addMonths(key, n) {
  let [y, m] = key.split('-').map(Number);
  m += n;
  while (m < 1) { m += 12; y--; }
  while (m > 12) { m -= 12; y++; }
  return `${y}-${pad(m)}`;
}
const daysIn = (key) => { const [y, m] = key.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const WD = ['일', '월', '화', '수', '목', '금', '토'];
function shiftDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); }
function mdDate(mo, da) {
  const now = new Date();
  let y = now.getFullYear();
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return todayStr();
  if (mo > now.getMonth() + 1) y -= 1; // 미래 월이면 작년
  const d = new Date(y, mo - 1, da);
  if (d.getMonth() !== mo - 1) return todayStr();
  return ymd(d);
}
function fmtDay(s) {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const yr = y !== new Date().getFullYear() ? `${y}년 ` : '';
  return `${yr}${m}월 ${d}일 (${WD[dt.getDay()]})`;
}
const fmtShort = (s) => { const [, m, d] = s.split('-').map(Number); return `${m}/${d}`; };
const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return (y !== new Date().getFullYear() ? `${y}년 ` : '') + `${m}월`; };
const normKey = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function pct(cur, base) {
  if (!base || base <= 0) return null;
  return Math.round(((cur - base) / base) * 100);
}
function pctHTML(p, label) {
  if (p === null || p === undefined) return `<span>${label} —</span>`;
  if (p === 0) return `<span>${label} 변화 없음</span>`;
  return `<span>${label} <b class="${p > 0 ? 'up' : 'down'}">${p > 0 ? '+' : ''}${p}%</b></span>`;
}
function deltaText(d) {
  if (!d) return '변화 없음';
  return `<b class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : '-'}${compact(Math.abs(d))}</b>`;
}
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/* ---------------- 기본값 ---------------- */
const DEFAULT_CATEGORIES = {
  expense: [
    { name: '식비', subs: ['외식', '배달', '장보기', '카페·간식'] },
    { name: '생활', subs: ['생활용품', '통신비', '공과금'] },
    { name: '주거', subs: ['월세·관리비', '대출이자'] },
    { name: '교통', subs: ['대중교통', '택시', '주유·주차'] },
    { name: '쇼핑', subs: ['의류·잡화', '전자기기', '기타 쇼핑'] },
    { name: '문화·여가', subs: ['구독 서비스', '취미', '여행', '술자리·모임'] },
    { name: '건강', subs: ['병원·약국', '운동'] },
    { name: '교육·자기계발', subs: ['도서', '강의'] },
    { name: '경조사·선물', subs: ['경조사', '선물'] },
    { name: '금융비용', subs: ['보험', '수수료', '세금'] },
    { name: '기타', subs: [] },
  ],
  income: [
    { name: '급여', subs: [] },
    { name: '부수입', subs: ['알바', '프리랜서', '중고판매'] },
    { name: '용돈', subs: [] },
    { name: '이자·배당', subs: ['이자', '배당'] },
    { name: '환급', subs: [] },
    { name: '기타 수입', subs: [] },
  ],
  transfer: [
    { name: '저축', subs: ['적금', '예금', '비상금'] },
    { name: '투자', subs: ['주식', '펀드·ETF', '코인'] },
    { name: '계좌 이동', subs: [] },
    { name: '카드대금', subs: [] },
    { name: '대출상환', subs: [] },
  ],
};
const DEFAULT_METHODS = ['신용카드', '체크카드', '계좌이체', '현금', '네이버페이', '카카오페이', '토스페이', '삼성페이', '애플페이', '페이코', '포인트·상품권', '자동이체', '기타'];
const TYPE_LABEL = { expense: '지출', income: '수입', transfer: '이체' };

function defaultSettings() {
  return {
    apiKey: '',
    model: 'claude-haiku-5-5',
    defaultMethod: '',
    categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
    methods: DEFAULT_METHODS.slice(),
    accounts: [],
    rules: {},
    lastBackup: null,
    dismissed: {},
    createdAt: Date.now(),
  };
}

/* 자주 쓰는 사용처·키워드 사전 (AI 없이 바로 분류) */
const MERCH = [
  // 식비 > 카페·간식
  { kw: ['스타벅스', '스벅'], m: '스타벅스', c: '식비', s: '카페·간식' },
  { kw: ['투썸플레이스', '투썸'], m: '투썸플레이스', c: '식비', s: '카페·간식' },
  { kw: ['이디야'], m: '이디야', c: '식비', s: '카페·간식' },
  { kw: ['메가커피', '메가mgc', '메가'], m: '메가커피', c: '식비', s: '카페·간식' },
  { kw: ['컴포즈커피', '컴포즈'], m: '컴포즈커피', c: '식비', s: '카페·간식' },
  { kw: ['빽다방'], m: '빽다방', c: '식비', s: '카페·간식' },
  { kw: ['폴바셋'], m: '폴바셋', c: '식비', s: '카페·간식' },
  { kw: ['블루보틀'], m: '블루보틀', c: '식비', s: '카페·간식' },
  { kw: ['할리스'], m: '할리스', c: '식비', s: '카페·간식' },
  { kw: ['커피빈'], m: '커피빈', c: '식비', s: '카페·간식' },
  { kw: ['배스킨라빈스', '베라'], m: '배스킨라빈스', c: '식비', s: '카페·간식' },
  { kw: ['파리바게뜨', '파바'], m: '파리바게뜨', c: '식비', s: '카페·간식' },
  { kw: ['뚜레쥬르'], m: '뚜레쥬르', c: '식비', s: '카페·간식' },
  { kw: ['카페', '커피', '디저트', '간식'], m: '', c: '식비', s: '카페·간식' },
  { kw: ['gs25', '지에스25'], m: 'GS25', c: '식비', s: '카페·간식' },
  { kw: ['씨유', 'cu편의점'], m: 'CU', c: '식비', s: '카페·간식' },
  { kw: ['세븐일레븐'], m: '세븐일레븐', c: '식비', s: '카페·간식' },
  { kw: ['이마트24'], m: '이마트24', c: '식비', s: '카페·간식' },
  { kw: ['편의점'], m: '', c: '식비', s: '카페·간식' },
  // 배달
  { kw: ['배달의민족', '배민'], m: '배달의민족', c: '식비', s: '배달' },
  { kw: ['요기요'], m: '요기요', c: '식비', s: '배달' },
  { kw: ['쿠팡이츠'], m: '쿠팡이츠', c: '식비', s: '배달' },
  { kw: ['배달'], m: '', c: '식비', s: '배달' },
  // 장보기
  { kw: ['이마트'], m: '이마트', c: '식비', s: '장보기' },
  { kw: ['홈플러스'], m: '홈플러스', c: '식비', s: '장보기' },
  { kw: ['롯데마트'], m: '롯데마트', c: '식비', s: '장보기' },
  { kw: ['코스트코'], m: '코스트코', c: '식비', s: '장보기' },
  { kw: ['트레이더스'], m: '트레이더스', c: '식비', s: '장보기' },
  { kw: ['마켓컬리', '컬리'], m: '컬리', c: '식비', s: '장보기' },
  { kw: ['하나로마트'], m: '하나로마트', c: '식비', s: '장보기' },
  { kw: ['노브랜드'], m: '노브랜드', c: '식비', s: '장보기' },
  { kw: ['마트', '장보기', '장봄'], m: '', c: '식비', s: '장보기' },
  // 외식
  { kw: ['점심', '저녁', '아침', '식당', '밥값', '회식', '외식'], m: '', c: '식비', s: '외식' },
  { kw: ['맥도날드', '맥날'], m: '맥도날드', c: '식비', s: '외식' },
  { kw: ['버거킹'], m: '버거킹', c: '식비', s: '외식' },
  { kw: ['롯데리아'], m: '롯데리아', c: '식비', s: '외식' },
  { kw: ['서브웨이'], m: '서브웨이', c: '식비', s: '외식' },
  { kw: ['맘스터치'], m: '맘스터치', c: '식비', s: '외식' },
  { kw: ['kfc'], m: 'KFC', c: '식비', s: '외식' },
  // 술자리
  { kw: ['술값', '술자리', '호프', '포차', '이자카야'], m: '', c: '문화·여가', s: '술자리·모임' },
  // 교통
  { kw: ['카카오t', '카카오택시'], m: '카카오T', c: '교통', s: '택시' },
  { kw: ['택시'], m: '', c: '교통', s: '택시' },
  { kw: ['지하철', '버스', '교통카드', '티머니', '교통비'], m: '', c: '교통', s: '대중교통' },
  { kw: ['ktx', 'srt', '코레일', '기차'], m: '', c: '교통', s: '대중교통' },
  { kw: ['주유', '기름값', 'gs칼텍스', 'sk에너지', '에쓰오일', '현대오일뱅크'], m: '', c: '교통', s: '주유·주차' },
  { kw: ['주차', '주차비', '하이패스', '통행료'], m: '', c: '교통', s: '주유·주차' },
  // 생활
  { kw: ['다이소'], m: '다이소', c: '생활', s: '생활용품' },
  { kw: ['올리브영', '올영'], m: '올리브영', c: '생활', s: '생활용품' },
  { kw: ['생필품', '생활용품'], m: '', c: '생활', s: '생활용품' },
  { kw: ['통신비', '핸드폰요금', '휴대폰요금', '폰요금', '알뜰폰'], m: '', c: '생활', s: '통신비' },
  { kw: ['전기요금', '가스요금', '수도요금', '공과금', '도시가스', '전기세', '가스비', '수도세'], m: '', c: '생활', s: '공과금' },
  // 주거
  { kw: ['월세', '관리비'], m: '', c: '주거', s: '월세·관리비' },
  { kw: ['대출이자'], m: '', c: '주거', s: '대출이자' },
  // 구독
  { kw: ['넷플릭스', '넷플'], m: '넷플릭스', c: '문화·여가', s: '구독 서비스' },
  { kw: ['유튜브프리미엄', '유튜브'], m: '유튜브 프리미엄', c: '문화·여가', s: '구독 서비스' },
  { kw: ['디즈니플러스', '디즈니'], m: '디즈니플러스', c: '문화·여가', s: '구독 서비스' },
  { kw: ['티빙'], m: '티빙', c: '문화·여가', s: '구독 서비스' },
  { kw: ['웨이브'], m: '웨이브', c: '문화·여가', s: '구독 서비스' },
  { kw: ['쿠팡플레이'], m: '쿠팡플레이', c: '문화·여가', s: '구독 서비스' },
  { kw: ['왓챠'], m: '왓챠', c: '문화·여가', s: '구독 서비스' },
  { kw: ['스포티파이'], m: '스포티파이', c: '문화·여가', s: '구독 서비스' },
  { kw: ['멜론'], m: '멜론', c: '문화·여가', s: '구독 서비스' },
  { kw: ['지니뮤직'], m: '지니뮤직', c: '문화·여가', s: '구독 서비스' },
  { kw: ['애플뮤직'], m: '애플뮤직', c: '문화·여가', s: '구독 서비스' },
  { kw: ['아이클라우드', 'icloud'], m: 'iCloud', c: '문화·여가', s: '구독 서비스' },
  { kw: ['쿠팡와우', '와우멤버십'], m: '쿠팡 와우', c: '문화·여가', s: '구독 서비스' },
  { kw: ['네이버플러스'], m: '네이버플러스', c: '문화·여가', s: '구독 서비스' },
  { kw: ['구독료', '구독'], m: '', c: '문화·여가', s: '구독 서비스' },
  // 여가
  { kw: ['cgv'], m: 'CGV', c: '문화·여가', s: '취미' },
  { kw: ['메가박스'], m: '메가박스', c: '문화·여가', s: '취미' },
  { kw: ['롯데시네마'], m: '롯데시네마', c: '문화·여가', s: '취미' },
  { kw: ['영화'], m: '', c: '문화·여가', s: '취미' },
  { kw: ['pc방', '피시방', '노래방', '볼링', '당구', '방탈출'], m: '', c: '문화·여가', s: '취미' },
  { kw: ['숙소', '호텔', '에어비앤비', '야놀자', '여기어때', '항공권', '비행기표'], m: '', c: '문화·여가', s: '여행' },
  // 건강
  { kw: ['병원', '약국', '의원', '치과', '한의원', '약값', '진료비'], m: '', c: '건강', s: '병원·약국' },
  { kw: ['헬스장', '헬스', '필라테스', '요가'], m: '', c: '건강', s: '운동' },
  // 교육
  { kw: ['교보문고', 'yes24', '예스24', '알라딘', '도서'], m: '', c: '교육·자기계발', s: '도서' },
  { kw: ['인강', '강의', '클래스101', '학원'], m: '', c: '교육·자기계발', s: '강의' },
  // 경조사
  { kw: ['축의금', '조의금', '부조'], m: '', c: '경조사·선물', s: '경조사' },
  { kw: ['선물'], m: '', c: '경조사·선물', s: '선물' },
  // 금융
  { kw: ['보험료', '보험'], m: '', c: '금융비용', s: '보험' },
  { kw: ['수수료'], m: '', c: '금융비용', s: '수수료' },
  // 의류 쇼핑몰
  { kw: ['무신사'], m: '무신사', c: '쇼핑', s: '의류·잡화' },
  { kw: ['29cm'], m: '29CM', c: '쇼핑', s: '의류·잡화' },
  { kw: ['에이블리'], m: '에이블리', c: '쇼핑', s: '의류·잡화' },
  { kw: ['지그재그'], m: '지그재그', c: '쇼핑', s: '의류·잡화' },
  { kw: ['유니클로'], m: '유니클로', c: '쇼핑', s: '의류·잡화' },
  // 종합 쇼핑몰: 산 물건으로 분류해야 해서 AI 또는 학습된 품목 규칙이 필요
  { kw: ['쿠팡'], m: '쿠팡', market: true },
  { kw: ['네이버쇼핑', '스마트스토어', '네이버'], m: '네이버쇼핑', market: true },
  { kw: ['알리익스프레스', '알리'], m: '알리익스프레스', market: true },
  { kw: ['테무'], m: '테무', market: true },
  { kw: ['11번가'], m: '11번가', market: true },
  { kw: ['g마켓', '지마켓'], m: 'G마켓', market: true },
  { kw: ['옥션'], m: '옥션', market: true },
  { kw: ['ssg닷컴', 'ssg'], m: 'SSG닷컴', market: true },
  { kw: ['오늘의집'], m: '오늘의집', market: true },
  { kw: ['아마존'], m: '아마존', market: true },
  // 수입
  { kw: ['월급', '급여'], m: '', t: 'income', c: '급여', s: '' },
  { kw: ['용돈'], m: '', t: 'income', c: '용돈', s: '' },
  { kw: ['이자'], m: '', t: 'income', c: '이자·배당', s: '이자' },
  { kw: ['배당금', '배당'], m: '', t: 'income', c: '이자·배당', s: '배당' },
  { kw: ['환급', '연말정산'], m: '', t: 'income', c: '환급', s: '' },
  { kw: ['알바비'], m: '', t: 'income', c: '부수입', s: '알바' },
  // 이체
  { kw: ['적금'], m: '', t: 'transfer', c: '저축', s: '적금' },
  { kw: ['예금'], m: '', t: 'transfer', c: '저축', s: '예금' },
  { kw: ['비상금'], m: '', t: 'transfer', c: '저축', s: '비상금' },
  { kw: ['증권계좌', '주식계좌', '증권'], m: '', t: 'transfer', c: '투자', s: '주식' },
  { kw: ['카드값', '카드대금'], m: '', t: 'transfer', c: '카드대금', s: '' },
  { kw: ['대출상환', '원금상환'], m: '', t: 'transfer', c: '대출상환', s: '' },
];
const MARKET_KEYS = new Set(MERCH.filter((e) => e.market).flatMap((e) => [normKey(e.m), ...e.kw.map(normKey)]));
const isMarket = (name) => MARKET_KEYS.has(normKey(name));

/* 간편결제는 먼저, 일반 결제 키워드는 나중에 처리 */
const PAY_KW = [
  [/네이버\s*페이|네페|n\s*페이/i, '네이버페이'],
  [/카카오\s*페이/, '카카오페이'],
  [/토스\s*페이/, '토스페이'],
  [/삼성\s*페이/, '삼성페이'],
  [/애플\s*페이/, '애플페이'],
  [/페이코/, '페이코'],
];
const METHOD_KW = [
  [/체크\s*카드|체크/, '체크카드'],
  [/현금/, '현금'],
  [/계좌\s*이체|이체|송금|계좌/, '계좌이체'],
  [/상품권|포인트|기프티콘/, '포인트·상품권'],
  [/신용\s*카드|카드|긁/, '신용카드'],
];

/* ---------------- IndexedDB ---------------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('ai-gagyebu', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('tx')) db.createObjectStore('tx', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  _req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  _s(name, mode) { return this.db.transaction(name, mode).objectStore(name); },
  all() { return this._req(this._s('tx', 'readonly').getAll()); },
  put(t) { return this._req(this._s('tx', 'readwrite').put(t)); },
  del(id) { return this._req(this._s('tx', 'readwrite').delete(id)); },
  clear() { return this._req(this._s('tx', 'readwrite').clear()); },
  getKV(k) { return this._req(this._s('kv', 'readonly').get(k)); },
  setKV(k, v) { return this._req(this._s('kv', 'readwrite').put(v, k)); },
};

/* ---------------- 상태 ---------------- */
const S = { tx: [], settings: defaultSettings() };
let lastResultIds = [];
let deferredInstall = null;

async function saveTx(t) {
  t.updatedAt = Date.now();
  const i = S.tx.findIndex((x) => x.id === t.id);
  if (i >= 0) S.tx[i] = t; else S.tx.push(t);
  await DB.put(t);
}
async function removeTx(id) {
  S.tx = S.tx.filter((x) => x.id !== id);
  await DB.del(id);
}
async function saveSettings() { await DB.setKV('settings', S.settings); }

function newTx(p = {}) {
  return Object.assign({
    id: uid(), type: 'expense', date: todayStr(), time: nowTime(),
    total: 0, myShare: 0, category: '기타', subcategory: '',
    merchant: '', item: '', method: '', account: '', toAccount: '',
    installment: 0, dutch: null, memo: '', raw: '', source: 'manual',
    status: 'ok', createdAt: Date.now(),
  }, p);
}

/* ---------------- 카테고리 도우미 ---------------- */
const catList = (type) => S.settings.categories[type] || [];
const catNames = (type) => catList(type).map((c) => c.name);
const subsOf = (type, name) => (catList(type).find((c) => c.name === name) || {}).subs || [];
function fallbackCat(type) {
  const names = catNames(type);
  const pref = { expense: '기타', income: '기타 수입', transfer: '계좌 이동' }[type];
  if (names.includes(pref)) return pref;
  return names[names.length - 1] || pref;
}
const PALETTE = ['#f97316', '#eab308', '#8b5cf6', '#06b6d4', '#ec4899', '#10b981', '#ef4444', '#3b82f6', '#a855f7', '#14b8a6', '#64748b', '#f59e0b'];
function catColor(type, name) {
  if (type === 'income') return '#3b82f6';
  if (type === 'transfer') return '#8a8f98';
  const i = catNames('expense').indexOf(name);
  if (i >= 0) return PALETTE[i % PALETTE.length];
  let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
const catLabel = (t) => t.category + (t.subcategory ? ' › ' + t.subcategory : '');
const knownMerchants = () => {
  const c = {};
  for (const t of S.tx) if (t.merchant) c[t.merchant] = (c[t.merchant] || 0) + 1;
  return Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, 200);
};

/* ---------------- 규칙 기반 파서 (AI 없이 바로 처리) ---------------- */
function extractAmount(s) {
  let best = 0, bestStr = '';
  const re = /(\d+(?:\.\d+)?)\s*만\s*(?:(\d+)\s*천)?\s*(\d+)?\s*원?|(\d+(?:\.\d+)?)\s*천\s*원?|(\d{1,3}(?:,\d{3})+|\d+)\s*원?/g;
  let m;
  while ((m = re.exec(s))) {
    let v = 0;
    if (m[1] !== undefined) v = parseFloat(m[1]) * 10000 + (m[2] ? +m[2] * 1000 : 0) + (m[3] ? +m[3] : 0);
    else if (m[4] !== undefined) v = parseFloat(m[4]) * 1000;
    else v = +m[5].replace(/,/g, '');
    if (v > best) { best = v; bestStr = m[0]; }
  }
  return { amount: Math.round(best), str: bestStr };
}

function findCategoryHit(s) {
  const ns = normKey(s);
  let cat = null, catLen = 0, market = null, marketLen = 0;
  // 학습된 규칙 (사용자가 고친 내용이 우선)
  for (const [key, r] of Object.entries(S.settings.rules)) {
    if (key.length < 2 || MARKET_KEYS.has(key)) continue;
    if (ns.includes(key) && key.length >= catLen) { cat = { ...r, kw: key, learned: true }; catLen = key.length; }
  }
  for (const e of MERCH) {
    for (const kw of e.kw) {
      const k = normKey(kw);
      if (!ns.includes(k)) continue;
      if (e.market) { if (k.length > marketLen) { market = { merchant: e.m, kw }; marketLen = k.length; } }
      else if (k.length > catLen) {
        cat = { type: e.t || 'expense', category: e.c, subcategory: e.s || '', merchant: e.m, kw };
        catLen = k.length;
      }
    }
  }
  // 쇼핑몰 이름 일부만 일반 키워드와 겹친 경우 (예: '쿠팡이츠')는 더 긴 쪽이 이김
  if (cat && market && catLen > marketLen && normKey(cat.kw).includes(normKey(market.kw))) market = null;
  return { cat, market };
}

function removeKw(s, kw) {
  if (!kw) return s;
  const i = s.toLowerCase().indexOf(String(kw).toLowerCase());
  return i >= 0 ? s.slice(0, i) + ' ' + s.slice(i + kw.length) : s;
}

function localParse(raw) {
  const text = String(raw || '').trim();
  const out = { ok: false, type: 'expense', date: todayStr(), time: '', method: '', account: '', installment: 0, dutchFlag: false, people: 0, total: 0 };
  if (!text) return out;
  if (/\n/.test(text) || text.length > 60) { out.multi = true; return out; }
  let s = ' ' + text.replace(/(^|\s)만\s*원/g, '$1 10000원').replace(/(^|\s)천\s*원/g, '$1 1000원') + ' ';
  let m;
  if (/그저께|그제/.test(s)) { out.date = shiftDays(-2); s = s.replace(/그저께|그제/, ' '); }
  else if (/어제/.test(s)) { out.date = shiftDays(-1); s = s.replace(/어제/, ' '); }
  else if (/오늘/.test(s)) s = s.replace(/오늘/, ' ');
  if ((m = s.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/))) { out.date = mdDate(+m[1], +m[2]); s = s.replace(m[0], ' '); }
  else if ((m = s.match(/(^|\s)(\d{1,2})\/(\d{1,2})(?=\s)/))) { out.date = mdDate(+m[2], +m[3]); s = s.replace(m[0], ' '); }
  else if ((m = s.match(/(^|\s)(\d{1,2})\s*일(?=\s)/))) { out.date = mdDate(new Date().getMonth() + 1, +m[2]); s = s.replace(m[0], ' '); }
  if ((m = s.match(/(\d{1,2}):(\d{2})/))) { out.time = pad(+m[1]) + ':' + m[2]; s = s.replace(m[0], ' '); }
  const dutchRe = /1\/n|n빵|엔빵|더치\s*페이|더치|반반|나눠\s*(서|냄|내기)?/gi;
  if (dutchRe.test(s)) { out.dutchFlag = true; s = s.replace(dutchRe, ' '); }
  if ((m = s.match(/(\d+)\s*명\s*(이서|이랑|하고|과|와|이)?/))) {
    const n = +m[1];
    out.people = m[2] === '이서' ? n : (m[2] ? n + 1 : n);
    s = s.replace(m[0], ' ');
  }
  if ((m = s.match(/(\d+)\s*개월/))) { out.installment = +m[1]; s = s.replace(m[0], ' '); }
  s = s.replace(/일시불/, ' ');
  const a = extractAmount(s);
  out.total = a.amount;
  if (a.str) s = s.replace(a.str, ' ');
  for (const acc of [...S.settings.accounts].sort((x, y) => y.length - x.length)) {
    if (acc && s.includes(acc)) { out.account = acc; s = s.replace(acc, ' '); break; }
  }
  for (const [re, name] of PAY_KW) { if (re.test(s)) { out.method = name; s = s.replace(re, ' '); break; } }
  const { cat, market } = findCategoryHit(s);
  if (cat) s = removeKw(s, cat.kw);
  if (market) s = removeKw(s, market.kw);
  if (!out.method) {
    for (const [re, name] of METHOD_KW) { if (re.test(s)) { out.method = name; s = s.replace(re, ' '); break; } }
  }
  if (!out.method && out.account) {
    out.method = /체크/.test(out.account) ? '체크카드' : /카드/.test(out.account) ? '신용카드' : /통장|은행|계좌|뱅크/.test(out.account) ? '계좌이체' : '';
  }
  if (!out.method) out.method = S.settings.defaultMethod || '';
  const leftover = s.replace(/\s+(에서|으로|로|에|을|를|이랑|하고|랑)(?=\s)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

  if (cat) {
    out.type = cat.type || 'expense';
    out.category = cat.category;
    out.subcategory = cat.subcategory || '';
    out.merchant = cat.merchant || (market ? market.merchant : '');
    out.item = leftover || (!cat.merchant ? cat.kw : '');
  } else {
    out.merchant = market ? market.merchant : '';
    out.item = leftover;
  }
  out.ok = !!(out.total > 0 && cat && (!out.dutchFlag || out.people > 1));
  return out;
}

function buildFromLocal(o, raw) {
  const type = o.type || 'expense';
  const total = o.total || 0;
  const date = o.date || todayStr();
  let category = o.category || fallbackCat(type);
  let status = o.ok ? 'ok' : 'review';
  if (!catNames(type).includes(category)) { category = fallbackCat(type); status = 'review'; }
  const subcategory = subsOf(type, category).includes(o.subcategory) ? o.subcategory : '';
  const t = newTx({
    type, date, time: o.time || (date === todayStr() ? nowTime() : ''),
    total, myShare: total, category, subcategory,
    merchant: o.merchant || '', item: o.item || '', method: o.method || '', account: o.account || '',
    installment: o.installment || 0, raw, source: 'text', status,
  });
  if (type === 'expense' && o.dutchFlag && o.people > 1 && total > 0) {
    const my = Math.round(total / o.people);
    t.myShare = my;
    t.dutch = { people: o.people, receivable: total - my, settled: false };
  }
  if (!total) t.status = 'review';
  return t;
}

/* ---------------- 학습 ---------------- */
function learnRule(t) {
  if (!t || t.status !== 'ok' || t.total <= 0) return;
  if (t.category === fallbackCat(t.type)) return;
  let key = '';
  if (t.merchant && !isMarket(t.merchant)) key = normKey(t.merchant);
  else if (t.item) key = normKey(String(t.item).split(/[\s,·/]+/)[0]);
  if (key.length < 2 || MARKET_KEYS.has(key)) return;
  S.settings.rules[key] = {
    type: t.type, category: t.category, subcategory: t.subcategory || '',
    merchant: t.merchant && !isMarket(t.merchant) ? t.merchant : '',
  };
  saveSettings();
}

/* ---------------- AI (Claude API) ---------------- */
const AI_TOOL = {
  name: 'record_transactions',
  description: '가계부 거래 기록을 저장한다.',
  input_schema: {
    type: 'object',
    properties: {
      transactions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
            date: { type: 'string', description: 'YYYY-MM-DD' },
            time: { type: 'string', description: 'HH:MM, 모르면 빈 문자열' },
            total: { type: 'integer', description: '결제 총액(원). 환불·취소는 음수' },
            my_share: { type: 'integer', description: '내 몫(원). 더치페이가 아니면 total과 같음' },
            dutch_people: { type: 'integer', description: '더치페이 인원(나 포함). 아니면 0' },
            receivable: { type: 'integer', description: '정산받을 돈. 아니면 0' },
            category: { type: 'string' },
            subcategory: { type: 'string' },
            merchant: { type: 'string', description: '사용처 이름(짧게)' },
            item: { type: 'string', description: '산 것·먹은 것' },
            method: { type: 'string', description: '결제수단' },
            account: { type: 'string', description: '출금된 카드·계좌 별칭, 수입은 입금 계좌' },
            to_account: { type: 'string', description: '이체일 때 받는 계좌·상품' },
            installment: { type: 'integer', description: '할부 개월, 일시불 0' },
            memo: { type: 'string' },
            confidence: { type: 'string', enum: ['high', 'low'] },
            question: { type: 'string', description: 'confidence가 low일 때 확인할 점' },
          },
          required: ['type', 'date', 'total', 'my_share', 'category', 'confidence'],
        },
      },
    },
    required: ['transactions'],
  },
};

function buildSystemPrompt() {
  const s = S.settings;
  const d = new Date();
  const cats = (t) => catList(t).map((c) => (c.subs.length ? `${c.name}(${c.subs.join(', ')})` : c.name)).join(' / ');
  return `너는 한국어 가계부 입력을 정리하는 도우미다. 사용자의 짧은 메모, 카드 승인 문자, 은행 알림, 영수증 사진을 거래 기록으로 바꿔 record_transactions 도구로만 답한다.

오늘: ${todayStr()} (${WD[d.getDay()]}요일), 현재 시각 ${nowTime()}

[유형]
- expense(지출): 돈을 쓴 것.
- income(수입): 월급, 부수입, 용돈, 이자·배당, 환급 등 들어온 돈.
- transfer(이체): 내 계좌 사이의 이동, 적금·예금 납입, 증권계좌 입금, 카드대금 출금. 소비가 아니다.

[카테고리] 반드시 아래 목록에서 고른다. 괄호 안은 소분류이며, 소분류가 맞는 게 없으면 빈 문자열.
지출: ${cats('expense')}
수입: ${cats('income')}
이체: ${cats('transfer')}
맞는 게 없으면 지출은 "${fallbackCat('expense')}", 수입은 "${fallbackCat('income')}", 이체는 "${fallbackCat('transfer')}".

[결제수단 목록] ${s.methods.join(', ')}
[사용자의 카드·계좌 별칭] ${s.accounts.length ? s.accounts.join(', ') : '(아직 없음)'}

[규칙]
1. 금액은 원 단위 정수. "1.2만"=12000, "만이천"=12000.
2. 날짜가 없으면 오늘. "어제", "그제", "지난 금요일" 등은 오늘 기준으로 계산. 연도가 없고 월이 오늘보다 미래면 작년으로 본다.
3. merchant(사용처)는 가게·서비스 이름을 짧게 정규화한다 (예: "스타벅스 강남R점" → "스타벅스"). 가게 이름이 없으면 빈 문자열.
4. item(내용)은 무엇을 샀거나 먹었는지 짧게. 영수증은 한 건으로 보고 주요 품목을 요약한다.
5. 쿠팡, 네이버쇼핑, 알리익스프레스, 테무, 11번가, G마켓 같은 종합 쇼핑몰은 merchant에 쇼핑몰 이름을 쓰고, 카테고리는 산 물건 기준으로 고른다.
6. 카드 문자: 카드사 이름으로 account를 채운다 (예: "신한카드", 체크카드면 "신한체크"). 위 별칭 목록에 비슷한 것이 있으면 그 이름을 그대로 쓴다. 카드번호, 승인번호, 마스킹된 이름, 누적금액은 절대 출력하지 않는다. "체크" 표시가 있으면 method는 체크카드, 아니면 신용카드. 일시불이면 installment 0, 할부면 개월 수.
7. 승인취소·환불은 total과 my_share를 음수로 쓴다.
8. 더치페이: 사용자가 전체를 결제하고 나중에 나눠 받는 경우 total=결제 총액, dutch_people=나를 포함한 인원, my_share=내 몫(총액÷인원, 원 단위 반올림), receivable=total-my_share. "친구 3명이랑"은 나 포함 4명, "3명이서"는 나 포함 3명. 친구가 결제하고 내가 내 몫만 보낸 경우는 더치페이가 아니라 total=my_share=보낸 금액, method=계좌이체.
9. 더치페이가 아니면 my_share=total, dutch_people=0, receivable=0.
10. 결제수단을 알 수 없으면 method는 빈 문자열. 문장에 "카드"만 있으면 신용카드.
11. 입력에 거래가 여러 건이면 각각 하나씩 만든다. 거래가 아닌 내용(광고, 잔액 안내만 있는 문자 등)은 무시하고, 거래가 하나도 없으면 빈 배열을 보낸다.
12. 금액이나 유형이 애매하면 confidence를 low로 하고 question에 무엇을 확인해야 하는지 한 문장으로 쓴다.`;
}

class AIError extends Error {
  constructor(msg, kind) { super(msg); this.kind = kind; }
}

async function callClaude(body) {
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': S.settings.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new AIError('인터넷 연결을 확인해 주세요', 'network');
  }
  if (!r.ok) {
    let detail = '';
    try { const j = await r.json(); detail = (j.error && j.error.message) || ''; } catch (e) { /* ignore */ }
    if (r.status === 401) throw new AIError('API 키가 올바르지 않아요. 설정에서 확인해 주세요', 'auth');
    if (r.status === 403) throw new AIError('이 API 키로는 요청할 수 없어요 (권한 또는 결제 상태 확인)', 'auth');
    if (r.status === 404 || /model/i.test(detail)) throw new AIError(`모델 이름을 확인해 주세요 (${S.settings.model})`, 'model');
    if (r.status === 429) throw new AIError('요청이 많거나 사용 한도에 도달했어요. 잠시 후 다시 시도해 주세요', 'rate');
    if (r.status >= 500) throw new AIError('AI 서버가 잠시 응답하지 않아요', 'network');
    throw new AIError(`AI 요청 실패 (${r.status}) ${detail}`.trim(), 'other');
  }
  return r.json();
}

async function aiParse(text, imageDataUrl) {
  const content = [];
  if (imageDataUrl) {
    const [meta, data] = imageDataUrl.split(',');
    const media = (meta.match(/data:(.*?);/) || [])[1] || 'image/jpeg';
    content.push({ type: 'image', source: { type: 'base64', media_type: media, data } });
  }
  content.push({ type: 'text', text: text ? `입력:\n${text}` : '이 영수증(또는 결제 화면)을 기록해줘.' });
  const j = await callClaude({
    model: S.settings.model,
    max_tokens: 2048,
    system: buildSystemPrompt(),
    tools: [AI_TOOL],
    tool_choice: { type: 'tool', name: 'record_transactions' },
    messages: [{ role: 'user', content }],
  });
  const tu = (j.content || []).find((c) => c.type === 'tool_use');
  if (!tu || !tu.input || !Array.isArray(tu.input.transactions)) throw new AIError('AI 응답을 이해하지 못했어요', 'other');
  return tu.input.transactions;
}

function fromAI(i, raw, source) {
  const type = ['expense', 'income', 'transfer'].includes(i.type) ? i.type : 'expense';
  let category = String(i.category || '').trim();
  if (!catNames(type).includes(category)) category = fallbackCat(type);
  const sub = String(i.subcategory || '').trim();
  const subcategory = subsOf(type, category).includes(sub) ? sub : '';
  const total = Math.round(Number(i.total) || 0);
  let my = Math.round(Number(i.my_share));
  if (!Number.isFinite(my) || my === 0) my = total;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(i.date || '') ? i.date : todayStr();
  const time = /^\d{2}:\d{2}$/.test(i.time || '') ? i.time : (date === todayStr() ? nowTime() : '');
  const method = String(i.method || '').trim();
  const account = String(i.account || '').trim();
  const toAccount = String(i.to_account || '').trim();
  if (method && !S.settings.methods.includes(method)) S.settings.methods.push(method);
  for (const a of [account, toAccount]) if (a && !S.settings.accounts.includes(a)) S.settings.accounts.push(a);
  const t = newTx({
    type, date, time, total, myShare: type === 'expense' ? my : total,
    category, subcategory,
    merchant: String(i.merchant || '').trim(), item: String(i.item || '').trim(),
    method, account, toAccount: type === 'transfer' ? toAccount : '',
    installment: Math.max(0, Math.round(Number(i.installment) || 0)),
    memo: String(i.memo || '').trim(), raw, source, status: 'ok',
  });
  const people = Math.round(Number(i.dutch_people) || 0);
  if (type === 'expense' && people > 1 && total > 0 && my < total) {
    t.dutch = { people, receivable: total - my, settled: false };
  } else if (type === 'expense') {
    t.myShare = my === total ? total : my;
  }
  if (!total || i.confidence === 'low') {
    t.status = 'review';
    if (i.question) t.question = String(i.question);
  }
  return t;
}

/* ---------------- 입력 처리 ---------------- */
let busy = false;

async function submitInput(text, imageDataUrl) {
  text = String(text || '').trim();
  if ((!text && !imageDataUrl) || busy) return false;
  const source = imageDataUrl ? 'photo' : (/\n/.test(text) || /승인|\[web발신\]|누적/i.test(text) ? 'paste' : 'text');

  if (!imageDataUrl) {
    const lp = localParse(text);
    if (lp.ok) {
      const t = buildFromLocal(lp, text);
      await saveTx(t);
      showResults([t]);
      refreshAll();
      return true;
    }
    if (!S.settings.apiKey) {
      const t = buildFromLocal(lp, text);
      t.status = 'review';
      t.question = 'AI 키가 없어서 일부만 자동으로 정리했어요. 카테고리와 금액을 확인해 주세요.';
      await saveTx(t);
      showResults([t]);
      refreshAll();
      return true;
    }
  } else if (!S.settings.apiKey) {
    toast('사진 인식은 설정에서 AI 키를 넣어야 쓸 수 있어요');
    return false;
  }

  if (!navigator.onLine) {
    const p = newTx({ status: 'pending', raw: text, source, pendingImage: imageDataUrl || null, total: 0, myShare: 0 });
    await saveTx(p);
    showResults([p]);
    refreshAll();
    return true;
  }

  busy = true;
  setBusyUI(true);
  try {
    const items = await aiParse(text, imageDataUrl);
    if (!items.length) {
      toast('기록할 거래를 찾지 못했어요. 금액을 넣어 다시 입력해 주세요');
      return false;
    }
    const txs = items.map((i) => fromAI(i, text || '(사진)', source));
    await saveSettings();
    for (const t of txs) { await saveTx(t); learnRule(t); }
    showResults(txs);
    refreshAll();
    return true;
  } catch (e) {
    if (e.kind === 'network') {
      const p = newTx({ status: 'pending', raw: text, source, pendingImage: imageDataUrl || null, total: 0, myShare: 0, error: e.message });
      await saveTx(p);
      showResults([p]);
      refreshAll();
      return true;
    }
    if (imageDataUrl) { toast(e.message); return false; }
    const t = buildFromLocal(localParse(text), text);
    t.status = 'review';
    t.question = e.message;
    await saveTx(t);
    showResults([t]);
    refreshAll();
    return true;
  } finally {
    busy = false;
    setBusyUI(false);
  }
}

let processing = false;
async function processPending() {
  if (processing || !S.settings.apiKey || !navigator.onLine) return;
  const list = S.tx.filter((t) => t.status === 'pending');
  if (!list.length) return;
  processing = true;
  try {
    for (const p of list) {
      try {
        const items = await aiParse(p.raw, p.pendingImage);
        if (!items.length) {
          p.status = 'review';
          p.question = '거래 내용을 찾지 못했어요. 직접 입력해 주세요.';
          delete p.pendingImage;
          await saveTx(p);
          continue;
        }
        const txs = items.map((i) => fromAI(i, p.raw || '(사진)', p.source));
        await removeTx(p.id);
        for (const t of txs) { await saveTx(t); learnRule(t); }
        lastResultIds = lastResultIds.flatMap((id) => (id === p.id ? txs.map((t) => t.id) : [id]));
      } catch (e) {
        p.error = e.message;
        await saveTx(p);
        if (e.kind !== 'other') break;
      }
    }
    await saveSettings();
  } finally {
    processing = false;
    refreshAll();
  }
}

/* ---------------- 집계 ---------------- */
const counted = (t) => t.status !== 'pending';
const amtOf = (t) => (t.type === 'expense' ? t.myShare : t.total);
function inMonth(t, key, dl) {
  if (t.date.slice(0, 7) !== key) return false;
  return !dl || +t.date.slice(8, 10) <= dl;
}
const effDL = (key, dl) => (dl ? Math.min(dl, daysIn(key)) : 0);
function sumType(type, key, dl, pred) {
  let s = 0;
  for (const t of S.tx) if (t.type === type && counted(t) && inMonth(t, key, dl) && (!pred || pred(t))) s += amtOf(t);
  return s;
}
function sumRange(type, from, to, pred) {
  let s = 0;
  for (const t of S.tx) if (t.type === type && counted(t) && t.date >= from && t.date <= to && (!pred || pred(t))) s += amtOf(t);
  return s;
}
function groupMonth(type, key, dl, keyFn) {
  const m = {};
  for (const t of S.tx) {
    if (t.type !== type || !counted(t) || !inMonth(t, key, dl)) continue;
    const k = keyFn(t);
    m[k] = (m[k] || 0) + amtOf(t);
  }
  return m;
}
function firstMonth() {
  let min = curMonth();
  for (const t of S.tx) if (counted(t) && t.date.slice(0, 7) < min) min = t.date.slice(0, 7);
  return min;
}
/** 직전 3개월 평균 (같은 일자 범위). 기록 시작 전 달은 제외 */
function avg3(key, dl, fn) {
  const fm = firstMonth();
  const ks = [1, 2, 3].map((i) => addMonths(key, -i)).filter((k) => k >= fm);
  if (!ks.length) return null;
  return ks.reduce((a, k) => a + fn(k, effDL(k, dl)), 0) / ks.length;
}
const periodOf = (key) => (key === curMonth() ? new Date().getDate() : 0);

function feedbackFor(t) {
  if (t.status === 'pending') return [t.error ? `대기 중: ${t.error}` : '인터넷이 연결되면 자동으로 분류할게요.'];
  const key = mkey(t.date);
  const isCur = key === curMonth();
  const dl = periodOf(key);
  const prev = addMonths(key, -1);
  const label = isCur ? '이번 달' : `${monthLabel(key)}`;
  const lines = [];
  if (t.type === 'expense') {
    const c = sumType('expense', key, 0, (x) => x.category === t.category);
    const p = sumType('expense', prev, effDL(prev, dl), (x) => x.category === t.category);
    const base = isCur ? '지난달 같은 기간' : '지난달';
    lines.push(`${esc(t.category)} ${label} <b>${compact(c)}</b> · ${p > 0 ? `${base}보다 ${deltaText(c - p)}` : `${base} 기록 없음`}`);
    if (t.subcategory) {
      const sc = sumType('expense', key, 0, (x) => x.category === t.category && x.subcategory === t.subcategory);
      const cnt = S.tx.filter((x) => x.type === 'expense' && counted(x) && inMonth(x, key, 0) && x.category === t.category && x.subcategory === t.subcategory).length;
      lines.push(`${esc(t.subcategory)} ${label} ${cnt}번째 · ${compact(sc)}`);
    }
    lines.push(`${label} 총지출 ${compact(sumType('expense', key, 0))}`);
    if (t.dutch && !t.dutch.settled) lines.push(`정산받을 돈 <b>${won(t.dutch.receivable)}</b> (내역 → 미정산에서 확인)`);
  } else if (t.type === 'income') {
    lines.push(`${label} 수입 <b>${compact(sumType('income', key, 0))}</b>`);
  } else {
    lines.push(`${esc(t.account || '내 계좌')} → ${esc(t.toAccount || t.category)} 이동 · 지출에는 포함하지 않아요`);
    const tc = sumType('transfer', key, 0, (x) => x.category === t.category);
    lines.push(`${label} ${esc(t.category)} 합계 ${compact(tc)}`);
  }
  return lines;
}

/* ---------------- 공통 렌더 ---------------- */
function txRowHTML(t) {
  const color = catColor(t.type, t.category);
  const pending = t.status === 'pending';
  const title = pending ? (t.raw || '사진 기록') : (t.merchant || t.item || t.category);
  const parts = [];
  if (!pending) {
    parts.push(t.subcategory || t.category);
    if (t.merchant && t.item) parts.push(t.item);
    if (t.method) parts.push(t.method + (t.installment ? ` ${t.installment}개월` : ''));
    if (t.time) parts.push(t.time);
  } else parts.push(t.error ? '분류 대기 · ' + t.error : '분류 대기 중');
  let amt = '', cls = '', small = '';
  if (pending) amt = '—';
  else if (t.type === 'expense') {
    if (t.myShare < 0) { amt = '+' + won(-t.myShare); cls = 'income'; small = '환불·취소'; }
    else amt = '-' + won(t.myShare);
    if (t.dutch) small = `총 ${won(t.total)} · ${t.dutch.settled ? '정산 완료' : '받을 돈 ' + won(t.dutch.receivable)}`;
  } else if (t.type === 'income') { amt = '+' + won(t.total); cls = 'income'; }
  else { amt = won(t.total); cls = 'transfer'; small = [t.account, t.toAccount].filter(Boolean).join(' → ') || '이체'; }
  const badge = t.status === 'review' ? '<span class="badge">확인</span>' : pending ? '<span class="badge">대기</span>' : '';
  return `<button class="tx" data-action="edit" data-id="${t.id}">
    <span class="dot" style="background:${color}">${esc((t.category || '?').slice(0, 1))}</span>
    <span class="grow"><div class="t1">${esc(title)}${badge}</div><div class="t2">${esc(parts.join(' · '))}</div></span>
    <span class="amt num ${cls}">${amt}${small ? `<small>${esc(small)}</small>` : ''}</span>
  </button>`;
}

function resultCardHTML(t) {
  const pending = t.status === 'pending';
  const title = pending ? (t.raw || '사진 기록') : (t.merchant || t.item || t.category);
  const meta = pending ? '' : [TYPE_LABEL[t.type], catLabel(t), t.merchant && t.item ? t.item : '', t.method, t.account, fmtShort(t.date) + (t.time ? ' ' + t.time : '')].filter(Boolean).join(' · ');
  let amt = '';
  if (!pending) {
    if (t.type === 'expense') amt = t.dutch ? `${won(t.myShare)}<div class="small muted" style="text-align:right;font-weight:500">총 ${won(t.total)} · ${t.dutch.people}명</div>` : won(t.myShare);
    else if (t.type === 'income') amt = `<span style="color:var(--income)">+${won(t.total)}</span>`;
    else amt = `<span style="color:var(--transfer)">${won(t.total)}</span>`;
  }
  const review = t.status === 'review' ? `<div class="banner" style="margin:10px 0 0">확인이 필요해요${t.question ? ': ' + esc(t.question) : ''}</div>` : '';
  return `<div class="card result-card">
    <div class="r-main"><div class="grow"><div class="r-title">${esc(title)}</div><div class="r-meta">${esc(meta)}</div></div><div class="r-amt num">${amt}</div></div>
    ${review}
    <div class="r-feedback">${feedbackFor(t).map((l) => `<div>${l}</div>`).join('')}</div>
    <div class="r-actions">
      <button class="chip-btn primary" data-action="edit" data-id="${t.id}">수정</button>
      <button class="chip-btn danger" data-action="delete" data-id="${t.id}">삭제</button>
      <button class="chip-btn" data-action="dismiss-results" style="margin-left:auto">닫기</button>
    </div>
  </div>`;
}

function showResults(txs) {
  lastResultIds = txs.map((t) => t.id);
  renderResults();
}
function renderResults() {
  const el = $('#results');
  if (!el) return;
  const txs = lastResultIds.map((id) => S.tx.find((t) => t.id === id)).filter(Boolean);
  el.innerHTML = txs.map(resultCardHTML).join('');
}
function setBusyUI(on) {
  const btn = $('#send-btn');
  if (btn) { btn.disabled = on; btn.textContent = on ? '분류 중…' : '기록'; }
  const el = $('#results');
  if (on && el) el.innerHTML = '<div class="card loading"><div class="spinner"></div>AI가 정리하고 있어요…</div>';
}

/* ---------------- 홈 ---------------- */
const ICON = {
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
  paste: '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4.5h6V7H9z"/><path d="M9 12h6M9 16h4"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/></svg>',
};

function initHome() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  $('#view-home').innerHTML = `
    <div id="home-head"></div>
    <div id="banners"></div>
    <div class="card composer">
      <textarea id="q" rows="2" placeholder="예) 스벅 5800 · 어제 택시 12000 카드&#10;카드 문자를 붙여넣거나 영수증을 찍어도 돼요"></textarea>
      <div class="composer-actions">
        <button class="icon-btn" data-action="photo" aria-label="영수증 사진">${ICON.camera}</button>
        <button class="icon-btn" data-action="paste" aria-label="붙여넣기">${ICON.paste}</button>
        ${SR ? `<button class="icon-btn" id="mic-btn" data-action="mic" aria-label="음성 입력">${ICON.mic}</button>` : ''}
        <button class="icon-btn" data-action="manual" aria-label="직접 입력">${ICON.pencil}</button>
        <button class="send-btn" id="send-btn" data-action="send">기록</button>
      </div>
    </div>
    <div id="results"></div>
    <h3>오늘</h3>
    <div id="today"></div>`;
  const q = $('#q');
  q.addEventListener('input', () => { q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, 180) + 'px'; });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); doSend(); } });
}

async function doSend() {
  const q = $('#q');
  const ok = await submitInput(q.value);
  if (ok) { q.value = ''; q.style.height = 'auto'; }
}

function needBackup() {
  if (!S.tx.length) return false;
  const week = 7 * 864e5;
  const last = S.settings.lastBackup;
  if (!last) {
    const oldest = Math.min(...S.tx.map((t) => t.createdAt || Date.now()));
    return Date.now() - oldest > week;
  }
  return Date.now() - last > week;
}

function updateHome() {
  const key = curMonth();
  const exp = sumType('expense', key, 0);
  const inc = sumType('income', key, 0);
  const today = todayStr();
  const todayExp = S.tx.filter((t) => t.type === 'expense' && counted(t) && t.date === today).reduce((a, t) => a + t.myShare, 0);
  $('#home-head').innerHTML = `<div class="home-head">
      <div><div class="title">${new Date().getMonth() + 1}월 지출</div><div class="big num">${won(exp)}</div></div>
      <div class="side">오늘 <b class="num">${won(todayExp)}</b><br>수입 <b class="num">${won(inc)}</b></div>
    </div>`;

  const b = [];
  const dis = S.settings.dismissed || {};
  if (!isStandalone() && !dis.install) {
    const how = isIOS() ? 'Safari 아래쪽 공유 버튼 → <b>홈 화면에 추가</b>' : (deferredInstall ? '<b>여기를 눌러 설치</b>' : '브라우저 메뉴 → <b>홈 화면에 추가</b> 또는 <b>앱 설치</b>');
    b.push(`<div class="banner info" data-action="install"><span>홈 화면에 설치해서 쓰세요: ${how}. 설치해야 기록이 안전하게 보관돼요.</span><span class="x" data-action="dismiss" data-key="install">×</span></div>`);
  }
  if (!S.settings.apiKey && !dis.nokey) b.push(`<div class="banner info" data-action="goto" data-tab="settings"><span>설정에서 <b>AI 키</b>를 넣으면 처음 보는 문장, 카드 문자, 영수증 사진도 자동으로 분류해요.</span><span class="x" data-action="dismiss" data-key="nokey">×</span></div>`);
  const rv = S.tx.filter((t) => t.status === 'review').length;
  if (rv) b.push(`<button class="banner" data-action="goto-filter" data-filter="review"><span>확인이 필요한 기록 <b>${rv}건</b></span><span class="x">›</span></button>`);
  const pd = S.tx.filter((t) => t.status === 'pending').length;
  if (pd) b.push(`<button class="banner" data-action="retry-pending"><span>분류 대기 <b>${pd}건</b> · ${navigator.onLine ? '눌러서 다시 시도' : '인터넷 연결 후 자동 처리'}</span><span class="x">↻</span></button>`);
  if (needBackup()) b.push(`<button class="banner" data-action="backup"><span>마지막 백업 후 7일이 지났어요. <b>지금 백업하기</b></span><span class="x">›</span></button>`);
  $('#banners').innerHTML = b.join('');

  const todays = S.tx.filter((t) => t.date === today).sort(sortDesc);
  $('#today').innerHTML = todays.length ? `<div class="card tight">${todays.map(txRowHTML).join('')}</div>` : '<div class="empty">오늘 기록이 아직 없어요</div>';
}

const sortDesc = (a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')) || (b.createdAt || 0) - (a.createdAt || 0);

/* ---------------- 내역 ---------------- */
const L = { month: curMonth(), filter: 'all', q: '' };
function renderList() {
  const el = $('#view-list');
  if (!$('#list-body', el)) {
    el.innerHTML = `
      <div class="month-nav" id="list-month"></div>
      <input class="search" id="list-q" type="search" placeholder="사용처, 내용, 메모 검색">
      <div class="chips" id="list-chips"></div>
      <div id="list-body"></div>`;
    $('#list-q', el).addEventListener('input', (e) => { L.q = e.target.value.trim(); renderListBody(); });
  }
  const special = L.filter === 'review' || L.filter === 'unsettled' || L.filter === 'pending';
  $('#list-month').innerHTML = special
    ? `<span class="label">${{ review: '확인 필요', unsettled: '미정산 더치페이', pending: '분류 대기' }[L.filter]}</span><span class="small muted">전체 기간</span>`
    : `<button data-action="list-month" data-d="-1" aria-label="이전 달">‹</button><span class="label">${monthLabel(L.month)}</span><button data-action="list-month" data-d="1" aria-label="다음 달" ${L.month >= curMonth() ? 'disabled style="opacity:.3"' : ''}>›</button>`;
  const chips = [['all', '전체'], ['expense', '지출'], ['income', '수입'], ['transfer', '이체'], ['review', '확인 필요'], ['unsettled', '미정산'], ['pending', '대기']];
  $('#list-chips').innerHTML = chips.map(([k, l]) => `<button class="chip ${L.filter === k ? 'on' : ''}" data-action="list-filter" data-filter="${k}">${l}</button>`).join('');
  renderListBody();
}
function renderListBody() {
  const special = L.filter === 'review' || L.filter === 'unsettled' || L.filter === 'pending';
  const q = normKey(L.q);
  let list = S.tx.filter((t) => {
    if (L.filter === 'review') return t.status === 'review';
    if (L.filter === 'pending') return t.status === 'pending';
    if (L.filter === 'unsettled') return t.dutch && !t.dutch.settled;
    if (mkey(t.date) !== L.month) return false;
    if (['expense', 'income', 'transfer'].includes(L.filter) && t.type !== L.filter) return false;
    return true;
  });
  if (q) list = list.filter((t) => normKey([t.merchant, t.item, t.memo, t.category, t.subcategory, t.method, t.account, t.raw].join(' ')).includes(q));
  list.sort(sortDesc);
  const body = $('#list-body');
  if (!list.length) { body.innerHTML = '<div class="empty">기록이 없어요</div>'; return; }
  let summary = '';
  if (!special) {
    const e = list.filter((t) => t.type === 'expense' && counted(t)).reduce((a, t) => a + t.myShare, 0);
    const i = list.filter((t) => t.type === 'income').reduce((a, t) => a + t.total, 0);
    summary = `<div class="card row between small"><span>지출 <b class="num">${won(e)}</b></span><span>수입 <b class="num" style="color:var(--income)">${won(i)}</b></span><span class="muted">${list.length}건</span></div>`;
  } else if (L.filter === 'unsettled') {
    const r = list.reduce((a, t) => a + t.dutch.receivable, 0);
    summary = `<div class="card small">받을 돈 합계 <b class="num">${won(r)}</b> · 정산이 끝나면 기록을 열어 <b>정산 완료</b>를 체크하세요.</div>`;
  }
  const groups = {};
  for (const t of list) (groups[t.date] = groups[t.date] || []).push(t);
  body.innerHTML = summary + Object.keys(groups).sort().reverse().map((d) => {
    const g = groups[d];
    const de = g.filter((t) => t.type === 'expense' && counted(t)).reduce((a, t) => a + t.myShare, 0);
    return `<div class="day-head"><span>${fmtDay(d)}</span><span class="num">${de ? '-' + won(de) : ''}</span></div><div class="card tight">${g.map(txRowHTML).join('')}</div>`;
  }).join('');
}

/* ---------------- 분석 ---------------- */
const ST = { mode: 'month', month: curMonth(), year: new Date().getFullYear(), open: {} };

function barChart(labels, series, h = 150, valueLabels = false) {
  const W = 340, H = h, padB = 20, padT = valueLabels ? 22 : 8;
  const n = labels.length;
  const gw = W / n;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const bw = Math.min(series.length === 1 ? 26 : 12, (gw - 6) / series.length);
  let out = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
  out += `<line x1="0" y1="${H - padB}" x2="${W}" y2="${H - padB}" stroke="currentColor" opacity=".12"/>`;
  labels.forEach((lb, i) => {
    const x0 = i * gw + gw / 2 - (bw * series.length) / 2;
    series.forEach((s, j) => {
      const v = Math.max(0, s.values[i] || 0);
      const bh = ((H - padB - padT) * v) / max;
      if (v > 0) out += `<rect x="${(x0 + j * bw).toFixed(1)}" y="${(H - padB - bh).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${Math.max(bh, 1.5).toFixed(1)}" rx="2" fill="${s.color}"/>`;
      if (valueLabels && v > 0) out += `<text x="${(x0 + j * bw + (bw - 2) / 2).toFixed(1)}" y="${(H - padB - bh - 6).toFixed(1)}" text-anchor="middle" font-size="10" fill="currentColor" opacity=".75">${esc(compact(v).replace('원', ''))}</text>`;
    });
    out += `<text x="${(i * gw + gw / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="10" fill="currentColor" opacity=".55">${esc(lb)}</text>`;
  });
  return out + '</svg>';
}

function renderStats() {
  const el = $('#view-stats');
  const seg = `<div class="seg"><button class="${ST.mode === 'month' ? 'on' : ''}" data-action="stats-mode" data-mode="month">월간</button><button class="${ST.mode === 'year' ? 'on' : ''}" data-action="stats-mode" data-mode="year">연간</button></div>`;
  el.innerHTML = seg + (ST.mode === 'month' ? statsMonthHTML() : statsYearHTML());
}

function changesHTML(curMap, baseMap, title) {
  const keys = new Set([...Object.keys(curMap), ...Object.keys(baseMap)]);
  const ds = [...keys].map((k) => ({ k, d: (curMap[k] || 0) - (baseMap[k] || 0), c: curMap[k] || 0, b: baseMap[k] || 0 })).filter((x) => Math.abs(x.d) >= 1000);
  const ups = ds.filter((x) => x.d > 0).sort((a, b) => b.d - a.d).slice(0, 3);
  const downs = ds.filter((x) => x.d < 0).sort((a, b) => a.d - b.d).slice(0, 3);
  if (!ups.length && !downs.length) return '';
  const row = (x) => `<div><span>${esc(x.k)} <span class="muted small">${compact(x.b)} → ${compact(x.c)}</span></span><span class="num">${deltaText(x.d)}${x.b > 0 ? ` <span class="small muted">(${x.d > 0 ? '+' : ''}${pct(x.c, x.b)}%)</span>` : ''}</span></div>`;
  return `<h3>${title}</h3><div class="card change-list">
    ${ups.length ? `<div class="small muted" style="padding-top:0">늘어난 소비</div>${ups.map(row).join('')}` : ''}
    ${downs.length ? `<div class="small muted" style="${ups.length ? 'margin-top:6px;border-top:1px solid var(--line);padding-top:10px' : 'padding-top:0'}">줄어든 소비</div>${downs.map(row).join('')}` : ''}
  </div>`;
}

function statsMonthHTML() {
  const key = ST.month;
  const isCur = key === curMonth();
  const dl = periodOf(key);
  const prev = addMonths(key, -1);
  const pdl = effDL(prev, dl);
  const exp = sumType('expense', key, dl), inc = sumType('income', key, dl);
  const pExp = sumType('expense', prev, pdl), pInc = sumType('income', prev, pdl);
  const aExp = avg3(key, dl, (k, d) => sumType('expense', k, d));
  const net = inc - exp;
  const rate = inc > 0 ? Math.round((net / inc) * 100) : null;
  const tr = sumType('transfer', key, dl, (t) => t.category === '저축' || t.category === '투자');

  let h = `<div class="month-nav"><button data-action="stats-month" data-d="-1" aria-label="이전 달">‹</button><span class="label">${monthLabel(key)}</span><button data-action="stats-month" data-d="1" aria-label="다음 달" ${isCur ? 'disabled style="opacity:.3"' : ''}>›</button></div>`;
  if (isCur) h += `<div class="note">${new Date().getMonth() + 1}월 ${dl}일까지 기준이에요. 지난달과 3개월 평균도 각 달 1~${dl}일로 맞춰 비교해요.</div>`;
  h += `<div class="kpis">
    <div class="kpi"><div class="k">지출</div><div class="v num">${compact(exp)}</div><div class="c">${pctHTML(pct(exp, pExp), '지난달')} · ${pctHTML(aExp ? pct(exp, aExp) : null, '평균')}</div></div>
    <div class="kpi"><div class="k">수입</div><div class="v num" style="color:var(--income)">${compact(inc)}</div><div class="c">${pctHTML(pct(inc, pInc), '지난달')}</div></div>
    <div class="kpi"><div class="k">남은 돈 (수입-지출)</div><div class="v num">${compact(net)}</div><div class="c">저축·투자로 이동 ${compact(tr)}</div></div>
    <div class="kpi"><div class="k">저축률</div><div class="v num">${rate === null ? '—' : rate + '%'}</div><div class="c">${inc > 0 ? '이달 수입 기준' : '이달 수입 기록 없음'}</div></div>
  </div>`;

  // 최근 6개월 추이
  const months = [-5, -4, -3, -2, -1, 0].map((i) => addMonths(key, i));
  const m6 = months.map((k) => sumType('expense', k, 0));
  h += `<h3>최근 6개월 지출</h3><div class="card chart">${barChart(months.map((k) => +k.slice(5) + '월'), [{ values: m6, color: 'var(--accent)' }], 150, true)}${isCur ? '<div class="legend"><span>이번 달은 진행 중</span></div>' : ''}</div>`;

  const cur = groupMonth('expense', key, dl, (t) => t.category);
  const base = groupMonth('expense', prev, pdl, (t) => t.category);
  h += changesHTML(cur, base, isCur ? '지난달 같은 기간 대비 변화' : '지난달 대비 변화');

  // 카테고리별
  const cats = Object.entries(cur).filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
  const maxV = Math.max(1, ...cats.map(([, v]) => v));
  h += `<h3>카테고리별 지출</h3>`;
  if (!cats.length) h += '<div class="card empty">이 달 지출 기록이 없어요</div>';
  else {
    h += '<div class="card" style="padding-top:6px;padding-bottom:6px">' + cats.map(([c, v]) => {
      const p = base[c] || 0;
      const a = avg3(key, dl, (k, d) => sumType('expense', k, d, (t) => t.category === c));
      const open = ST.open[c];
      let subs = '';
      if (open) {
        const sm = groupMonth('expense', key, dl, (t) => (t.category === c ? t.subcategory || '(소분류 없음)' : null));
        delete sm.null;
        const pm = groupMonth('expense', prev, pdl, (t) => (t.category === c ? t.subcategory || '(소분류 없음)' : null));
        subs = `<div class="subs">${Object.entries(sm).sort((x, y) => y[1] - x[1]).map(([s, sv]) => `<div><span>${esc(s)}</span><span class="num">${won(sv)} ${pm[s] ? `<span class="small">(${deltaText(sv - pm[s])})</span>` : ''}</span></div>`).join('')}</div>`;
      }
      return `<button class="cat-row" data-action="toggle-cat" data-cat="${esc(c)}">
        <div class="top"><span class="dot" style="width:10px;height:10px;border-radius:3px;background:${catColor('expense', c)}"></span><span class="name">${esc(c)}</span><span class="val num">${won(v)}</span></div>
        <div class="bar"><i style="width:${Math.max(2, (v / maxV) * 100)}%;background:${catColor('expense', c)}"></i></div>
        <div class="cmp">${pctHTML(pct(v, p), '지난달')}${pctHTML(a ? pct(v, a) : null, '3개월 평균')}<span style="margin-left:auto">${exp ? Math.round((v / exp) * 100) : 0}%</span></div>
        ${subs}
      </button>`;
    }).join('') + '</div>';
  }

  // 사용처 TOP
  const mer = {};
  for (const t of S.tx) {
    if (t.type !== 'expense' || !counted(t) || !inMonth(t, key, dl)) continue;
    const k = t.merchant || t.item || '(사용처 없음)';
    mer[k] = mer[k] || { v: 0, n: 0 };
    mer[k].v += t.myShare; mer[k].n++;
  }
  const topM = Object.entries(mer).sort((a, b) => b[1].v - a[1].v).slice(0, 5);
  if (topM.length) h += `<h3>많이 쓴 곳 TOP 5</h3><div class="card list-plain">${topM.map(([k, x], i) => `<div><span>${i + 1}. ${esc(k)} <span class="muted small">${x.n}회</span></span><span class="num">${won(x.v)}</span></div>`).join('')}</div>`;

  // 결제수단
  const meth = groupMonth('expense', key, dl, (t) => t.method || '미지정');
  const ml = Object.entries(meth).sort((a, b) => b[1] - a[1]);
  if (ml.length) h += `<h3>결제수단별</h3><div class="card list-plain">${ml.map(([k, v]) => `<div><span>${esc(k)}</span><span class="num">${won(v)} <span class="muted small">${exp ? Math.round((v / exp) * 100) : 0}%</span></span></div>`).join('')}</div>`;

  // 평소보다 큰 지출
  const big = [];
  for (const t of S.tx) {
    if (t.type !== 'expense' || !counted(t) || !inMonth(t, key, dl) || t.myShare < 10000) continue;
    const from = ymd(new Date(new Date(t.date).getTime() - 90 * 864e5));
    const prior = S.tx.filter((x) => x.type === 'expense' && counted(x) && x.category === t.category && x.date < t.date && x.date >= from && x.myShare > 0);
    if (prior.length < 3) continue;
    const avg = prior.reduce((a, x) => a + x.myShare, 0) / prior.length;
    if (t.myShare >= avg * 2) big.push({ t, avg });
  }
  if (big.length) h += `<h3>평소보다 큰 지출</h3><div class="card tight">${big.sort((a, b) => b.t.myShare - a.t.myShare).slice(0, 5).map(({ t, avg }) => txRowHTML(t).replace('</div></span>', ` · 평소 ${esc(t.category)} 1회 평균 ${compact(avg)}</div></span>`)).join('')}</div>`;

  // 미정산
  const uns = S.tx.filter((t) => t.dutch && !t.dutch.settled).sort(sortDesc);
  if (uns.length) h += `<h3>미정산 더치페이 · 받을 돈 ${won(uns.reduce((a, t) => a + t.dutch.receivable, 0))}</h3><div class="card tight">${uns.slice(0, 5).map(txRowHTML).join('')}</div>`;
  return h;
}

function statsYearHTML() {
  const y = ST.year;
  const thisY = new Date().getFullYear();
  const isCur = y === thisY;
  const from = `${y}-01-01`, to = isCur ? todayStr() : `${y}-12-31`;
  const pFrom = `${y - 1}-01-01`, pTo = isCur ? `${y - 1}-${todayStr().slice(5)}` : `${y - 1}-12-31`;
  const exp = sumRange('expense', from, to), inc = sumRange('income', from, to);
  const pExp = sumRange('expense', pFrom, pTo), pInc = sumRange('income', pFrom, pTo);
  const hasPrev = S.tx.some((t) => counted(t) && t.date >= pFrom && t.date <= pTo);
  const net = inc - exp;
  const rate = inc > 0 ? Math.round((net / inc) * 100) : null;
  const monthsElapsed = isCur ? new Date().getMonth() + 1 : 12;
  const months = Array.from({ length: 12 }, (_, i) => `${y}-${pad(i + 1)}`);
  const mExp = months.map((k) => sumType('expense', k, 0));
  const mInc = months.map((k) => sumType('income', k, 0));
  const fm = firstMonth();
  const activeMonths = months.filter((k, i) => k >= fm && i < monthsElapsed).length || 1;

  let h = `<div class="month-nav"><button data-action="stats-year" data-d="-1" aria-label="이전 해">‹</button><span class="label">${y}년</span><button data-action="stats-year" data-d="1" aria-label="다음 해" ${isCur ? 'disabled style="opacity:.3"' : ''}>›</button></div>`;
  if (isCur) h += `<div class="note">오늘까지 기준이에요. 작년과도 1월 1일~${new Date().getMonth() + 1}월 ${new Date().getDate()}일 같은 기간으로 비교해요.</div>`;
  h += `<div class="kpis">
    <div class="kpi"><div class="k">연간 지출</div><div class="v num">${compact(exp)}</div><div class="c">${pctHTML(hasPrev ? pct(exp, pExp) : null, '작년')}</div></div>
    <div class="kpi"><div class="k">연간 수입</div><div class="v num" style="color:var(--income)">${compact(inc)}</div><div class="c">${pctHTML(hasPrev ? pct(inc, pInc) : null, '작년')}</div></div>
    <div class="kpi"><div class="k">남은 돈 (수입-지출)</div><div class="v num">${compact(net)}</div><div class="c">저축률 ${rate === null ? '—' : rate + '%'}</div></div>
    <div class="kpi"><div class="k">월평균 지출</div><div class="v num">${compact(exp / activeMonths)}</div><div class="c">기록한 ${activeMonths}개월 기준</div></div>
  </div>`;
  h += `<h3>월별 수입·지출</h3><div class="card chart">${barChart(months.map((k) => +k.slice(5) + ''), [
    { values: mInc, color: 'color-mix(in srgb, var(--income) 45%, transparent)' },
    { values: mExp, color: 'var(--accent)' },
  ], 160)}<div class="legend"><span><i style="background:color-mix(in srgb, var(--income) 45%, transparent)"></i>수입</span><span><i style="background:var(--accent)"></i>지출</span></div></div>`;

  const done = isCur ? monthsElapsed - 1 : 12; // 진행 중인 이번 달은 제외
  const nonzero = mExp.map((v, i) => [v, i]).filter(([v, i]) => v > 0 && i < done);
  if (nonzero.length >= 2) {
    const minI = [...nonzero].sort((a, b) => a[0] - b[0])[0][1];
    const maxI = [...nonzero].sort((a, b) => b[0] - a[0])[0][1];
    h += `<div class="card list-plain"><div><span>지출이 가장 많았던 달</span><span class="num"><b>${maxI + 1}월</b> ${compact(mExp[maxI])}</span></div><div><span>지출이 가장 적었던 달</span><span class="num"><b>${minI + 1}월</b> ${compact(mExp[minI])}</span></div></div>`;
  }

  const catY = {}, catP = {};
  for (const t of S.tx) {
    if (t.type !== 'expense' || !counted(t)) continue;
    if (t.date >= from && t.date <= to) catY[t.category] = (catY[t.category] || 0) + t.myShare;
    if (t.date >= pFrom && t.date <= pTo) catP[t.category] = (catP[t.category] || 0) + t.myShare;
  }
  if (hasPrev) h += changesHTML(catY, catP, '작년 대비 가장 크게 변한 소비');
  else h += `<div class="note">작년 기록이 쌓이면 작년과 비교한 변화도 보여드려요.</div>`;

  const cats = Object.entries(catY).sort((a, b) => b[1] - a[1]);
  const maxV = Math.max(1, ...cats.map(([, v]) => v));
  h += `<h3>카테고리별 연간 지출</h3>`;
  if (!cats.length) h += '<div class="card empty">이 해 지출 기록이 없어요</div>';
  else h += '<div class="card" style="padding-top:6px;padding-bottom:6px">' + cats.map(([c, v]) => `<div class="cat-row">
      <div class="top"><span class="dot" style="width:10px;height:10px;border-radius:3px;background:${catColor('expense', c)}"></span><span class="name">${esc(c)}</span><span class="val num">${won(v)}</span></div>
      <div class="bar"><i style="width:${Math.max(2, (v / maxV) * 100)}%;background:${catColor('expense', c)}"></i></div>
      <div class="cmp">${hasPrev ? pctHTML(pct(v, catP[c] || 0), '작년') : ''}<span>월평균 ${compact(v / activeMonths)}</span><span style="margin-left:auto">${exp ? Math.round((v / exp) * 100) : 0}%</span></div>
    </div>`).join('') + '</div>';

  const mer = {};
  for (const t of S.tx) {
    if (t.type !== 'expense' || !counted(t) || t.date < from || t.date > to) continue;
    const k = t.merchant || t.item || '(사용처 없음)';
    mer[k] = mer[k] || { v: 0, n: 0 };
    mer[k].v += t.myShare; mer[k].n++;
  }
  const topM = Object.entries(mer).sort((a, b) => b[1].v - a[1].v).slice(0, 10);
  if (topM.length) h += `<h3>올해 많이 쓴 곳 TOP 10</h3><div class="card list-plain">${topM.map(([k, x], i) => `<div><span>${i + 1}. ${esc(k)} <span class="muted small">${x.n}회</span></span><span class="num">${won(x.v)}</span></div>`).join('')}</div>`;

  const incCat = {};
  for (const t of S.tx) if (t.type === 'income' && counted(t) && t.date >= from && t.date <= to) incCat[t.category] = (incCat[t.category] || 0) + t.total;
  const il = Object.entries(incCat).sort((a, b) => b[1] - a[1]);
  if (il.length) h += `<h3>수입원별</h3><div class="card list-plain">${il.map(([k, v]) => `<div><span>${esc(k)}</span><span class="num">${won(v)}</span></div>`).join('')}</div>`;
  return h;
}

/* ---------------- 설정 ---------------- */
const SET = { catType: 'expense' };
function tagList(items, kind) {
  return `<div class="tag-list">${items.map((x, i) => `<span class="tag">${esc(x)}<button class="del" data-action="list-del" data-kind="${kind}" data-i="${i}" aria-label="삭제">×</button></span>`).join('')}<button class="tag add" data-action="list-add" data-kind="${kind}">+ 추가</button></div>`;
}
async function renderSettings() {
  const s = S.settings;
  let persisted = null;
  try { persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (e) { /* ignore */ }
  const rules = Object.entries(s.rules);
  const cats = catList(SET.catType);
  $('#view-settings').innerHTML = `
    <h2 style="margin:4px 4px 14px">설정</h2>
    <div class="card set-group">
      <h4>AI 연결</h4>
      <p>Claude API 키는 이 폰에만 저장돼요. 분류할 문장이나 사진만 AI로 보내고, 쌓인 기록은 보내지 않아요. Anthropic 콘솔에서 월 사용 한도를 낮게 걸어두는 걸 권해요.</p>
      <label class="field"><span>API 키</span><input id="set-key" type="password" autocomplete="off" placeholder="sk-ant-..." value="${esc(s.apiKey)}"></label>
      <label class="field"><span>모델</span><input id="set-model" type="text" autocomplete="off" value="${esc(s.model)}"></label>
      <div class="btn-row"><button class="btn primary" data-action="save-ai">저장</button><button class="btn" data-action="test-ai">연결 테스트</button></div>
    </div>

    <div class="card set-group">
      <h4>기본 결제수단</h4>
      <p>입력에 결제수단이 없을 때 자동으로 채워요.</p>
      <label class="field" style="margin:0"><select id="set-default-method"><option value="">비워두기</option>${s.methods.map((m) => `<option ${m === s.defaultMethod ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
    </div>

    <div class="card set-group">
      <h4>카테고리</h4>
      <div class="seg">${['expense', 'income', 'transfer'].map((t) => `<button class="${SET.catType === t ? 'on' : ''}" data-action="set-cat-type" data-type="${t}">${TYPE_LABEL[t]}</button>`).join('')}</div>
      ${cats.map((c, ci) => `<div class="cat-edit">
        <div class="head"><span class="dot" style="width:10px;height:10px;border-radius:3px;background:${catColor(SET.catType, c.name)}"></span><span class="grow">${esc(c.name)}</span>
          <button data-action="cat-rename" data-i="${ci}">이름 변경</button><button data-action="cat-del" data-i="${ci}" style="color:var(--up)">삭제</button></div>
        <div class="tag-list">${c.subs.map((sb, si) => `<span class="tag">${esc(sb)}<button class="del" data-action="sub-del" data-i="${ci}" data-si="${si}" aria-label="삭제">×</button></span>`).join('')}<button class="tag add" data-action="sub-add" data-i="${ci}">+ 소분류</button></div>
      </div>`).join('')}
      <div class="btn-row"><button class="btn" data-action="cat-add">+ ${TYPE_LABEL[SET.catType]} 카테고리 추가</button></div>
    </div>

    <div class="card set-group">
      <h4>결제수단</h4>
      ${tagList(s.methods, 'methods')}
    </div>

    <div class="card set-group">
      <h4>카드·계좌 별칭</h4>
      <p>"신한카드", "국민 월급통장"처럼 별칭만 적어주세요. 카드번호나 계좌번호는 넣지 마세요. 카드 문자를 붙여넣으면 새 카드사가 자동으로 추가돼요.</p>
      ${tagList(s.accounts, 'accounts')}
    </div>

    <div class="card set-group">
      <h4>학습된 분류 ${rules.length}개</h4>
      <p>한 번 고친 분류는 기억해서, 다음부터는 AI 없이 바로 처리해요.</p>
      ${rules.length ? `<details><summary class="small muted">목록 보기</summary><div class="list-plain" style="margin-top:6px">${rules.map(([k, r]) => `<div><span>${esc(r.merchant || k)} <span class="muted small">→ ${esc(r.category)}${r.subcategory ? ' › ' + esc(r.subcategory) : ''}</span></span><button class="chip-btn danger" data-action="rule-del" data-key="${esc(k)}">삭제</button></div>`).join('')}</div></details>` : '<p style="margin:0">아직 없어요.</p>'}
    </div>

    <div class="card set-group">
      <h4>데이터</h4>
      <p>모든 기록은 이 폰에만 있어요. 폰을 바꾸거나 잃어버리면 백업 파일로만 되살릴 수 있으니, 주기적으로 백업해서 iCloud·구글 드라이브 등에 보관하세요.
      ${s.lastBackup ? `<br>마지막 백업: ${new Date(s.lastBackup).toLocaleString('ko-KR')}` : '<br>아직 백업한 적이 없어요.'}
      ${persisted === null ? '' : persisted ? '<br>저장소 보호: <b>켜짐</b> (브라우저가 임의로 지우지 않아요)' : '<br>저장소 보호: 꺼짐 — 홈 화면에 설치해서 쓰면 더 안전해요.'}</p>
      <div class="btn-row"><button class="btn primary" data-action="backup">백업 파일 만들기</button><button class="btn" data-action="import">백업 불러오기</button></div>
      <div class="btn-row"><button class="btn" data-action="export-csv">엑셀(CSV)로 내보내기</button></div>
      <div class="btn-row"><button class="btn danger" data-action="wipe">모든 기록 삭제</button></div>
    </div>
    <p class="note" style="text-align:center">AI 가계부 v${APP_VERSION} · 기록 ${S.tx.length}건</p>`;
  $('#set-default-method').addEventListener('change', async (e) => { S.settings.defaultMethod = e.target.value; await saveSettings(); toast('저장했어요'); });
}

/* ---------------- 편집 시트 ---------------- */
let D = null;      // 편집 중인 초안
let ORIG = null;   // 원본 (새 기록이면 null)

function openSheet(html) {
  const sh = $('#sheet');
  $('.sheet-panel', sh).innerHTML = html;
  sh.classList.add('open');
  sh.setAttribute('aria-hidden', 'false');
}
function closeSheet() {
  const sh = $('#sheet');
  sh.classList.remove('open');
  sh.setAttribute('aria-hidden', 'true');
  D = null; ORIG = null;
  setTimeout(() => { if (!sh.classList.contains('open')) $('.sheet-panel', sh).innerHTML = ''; }, 300);
}

function openEditor(t) {
  ORIG = t ? JSON.parse(JSON.stringify(t)) : null;
  D = JSON.parse(JSON.stringify(t || newTx({ source: 'manual', method: S.settings.defaultMethod || '' })));
  if (!t) { D.category = catNames('expense')[0] || '기타'; D.time = nowTime(); }
  D._dutchOn = !!D.dutch;
  D._people = D.dutch ? D.dutch.people : 2;
  D._my = D.dutch ? D.myShare : 0;
  D._settled = D.dutch ? !!D.dutch.settled : false;
  renderEditor();
}

function selectHTML(name, options, value, { empty = '선택 안 함', add = true } = {}) {
  const opts = options.slice();
  if (value && !opts.includes(value)) opts.push(value);
  return `<select name="${name}">${empty !== null ? `<option value="">${empty}</option>` : ''}${opts.map((o) => `<option value="${esc(o)}" ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}${add ? '<option value="__add__">+ 직접 추가…</option>' : ''}</select>`;
}

function renderEditor() {
  const t = D;
  const isNew = !ORIG;
  const typeSeg = `<div class="seg">${['expense', 'income', 'transfer'].map((k) => `<button type="button" class="${t.type === k ? 'on' : ''}" data-action="ed-type" data-type="${k}">${TYPE_LABEL[k]}</button>`).join('')}</div>`;
  const subs = subsOf(t.type, t.category);
  const merchants = knownMerchants();
  let fields = `
    <label class="field"><span>${t.type === 'expense' && t._dutchOn ? '결제 총액' : '금액'} (원)</span><input name="total" inputmode="numeric" autocomplete="off" value="${t.total ? t.total : ''}" placeholder="0"></label>
    <div class="grid2">
      <label class="field"><span>날짜</span><input name="date" type="date" value="${esc(t.date)}"></label>
      <label class="field"><span>시간</span><input name="time" type="time" value="${esc(t.time || '')}"></label>
    </div>
    <div class="grid2">
      <label class="field"><span>카테고리</span>${selectHTML('category', catNames(t.type), t.category, { empty: null })}</label>
      <label class="field"><span>소분류</span>${selectHTML('subcategory', subs, t.subcategory)}</label>
    </div>`;
  if (t.type === 'expense') {
    fields += `
    <label class="field"><span>사용처 (어디서)</span><input name="merchant" list="merchant-list" autocomplete="off" value="${esc(t.merchant)}" placeholder="예) 쿠팡, ○○식당"></label>
    <label class="field"><span>내용 (무엇을)</span><input name="item" autocomplete="off" value="${esc(t.item)}" placeholder="예) 무선 이어폰, 삼겹살 3인분"></label>
    <div class="grid2">
      <label class="field"><span>결제수단</span>${selectHTML('method', S.settings.methods, t.method)}</label>
      <label class="field"><span>출금 카드·계좌</span>${selectHTML('account', S.settings.accounts, t.account)}</label>
    </div>
    ${t.method === '신용카드' ? `<label class="field"><span>할부 (개월, 일시불은 0)</span><input name="installment" inputmode="numeric" value="${t.installment || 0}"></label>` : ''}
    <label class="check"><input type="checkbox" name="dutchOn" ${t._dutchOn ? 'checked' : ''}> 더치페이 (내가 먼저 전체 결제)</label>
    ${t._dutchOn ? `<div class="dutch-box">
      <div class="grid2">
        <label class="field"><span>인원 (나 포함)</span><input name="people" inputmode="numeric" value="${t._people || 2}"></label>
        <label class="field"><span>내 몫</span><input name="my" inputmode="numeric" value="${t._my || ''}" placeholder="${t.total && t._people > 1 ? Math.round(t.total / t._people) : '자동 계산'}"></label>
      </div>
      <div class="small">정산받을 돈 <b class="num" id="ed-recv">${won(dutchCalc().receivable)}</b></div>
      <label class="check" style="margin:10px 0 0"><input type="checkbox" name="settled" ${t._settled ? 'checked' : ''}> 정산 완료</label>
    </div>` : `<p class="small muted" style="margin:-6px 0 12px">친구가 결제하고 내 몫만 보냈다면 더치페이를 끄고 보낸 금액만 적으세요.</p>`}`;
  } else if (t.type === 'income') {
    fields += `
    <label class="field"><span>보낸 곳 (어디서)</span><input name="merchant" list="merchant-list" autocomplete="off" value="${esc(t.merchant)}" placeholder="예) 회사, 크몽"></label>
    <label class="field"><span>내용</span><input name="item" autocomplete="off" value="${esc(t.item)}"></label>
    <div class="grid2">
      <label class="field"><span>받은 방법</span>${selectHTML('method', S.settings.methods, t.method)}</label>
      <label class="field"><span>입금 계좌</span>${selectHTML('account', S.settings.accounts, t.account)}</label>
    </div>`;
  } else {
    fields += `
    <div class="grid2">
      <label class="field"><span>보내는 계좌</span>${selectHTML('account', S.settings.accounts, t.account)}</label>
      <label class="field"><span>받는 곳</span>${selectHTML('toAccount', S.settings.accounts, t.toAccount)}</label>
    </div>
    <label class="field"><span>내용</span><input name="item" autocomplete="off" value="${esc(t.item)}" placeholder="예) 12월 적금"></label>
    <p class="small muted" style="margin:-6px 0 12px">이체는 내 돈의 위치만 바뀐 거라 지출로 계산하지 않아요.</p>`;
  }
  fields += `<label class="field"><span>메모</span><textarea name="memo" rows="2">${esc(t.memo)}</textarea></label>`;

  const reviewNote = t.status === 'review' && t.question ? `<div class="banner">${esc(t.question)}</div>` : '';
  const raw = t.raw && t.raw !== '(사진)' ? `<div class="raw">원문: ${esc(t.raw)}</div>` : '';
  openSheet(`
    <div class="grabber"></div>
    <div class="sheet-title"><h2>${isNew ? '직접 입력' : '기록 수정'}</h2><button data-close-sheet>닫기</button></div>
    ${reviewNote}${raw}
    <form id="edit-form" onsubmit="return false">
      ${typeSeg}
      ${fields}
      <datalist id="merchant-list">${merchants.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
      <button type="button" class="btn primary" data-action="ed-save">저장</button>
      ${!isNew ? `<div class="btn-row">
        ${t.type === 'expense' && t.total > 0 ? '<button type="button" class="btn" data-action="ed-refund">환불·취소 기록</button>' : ''}
        <button type="button" class="btn danger" data-action="ed-delete">삭제</button>
      </div>` : ''}
    </form>`);
  const f = $('#edit-form');
  f.addEventListener('change', onEditorChange);
  f.addEventListener('input', onEditorInput);
}

const parseAmt = (v) => { const n = Number(String(v ?? '').replace(/[^\d-]/g, '')); return Number.isFinite(n) ? n : 0; };
function dutchCalc() {
  const total = D.total || 0;
  const people = Math.max(2, D._people || 2);
  const my = D._my || Math.round(total / people);
  return { my, receivable: Math.max(0, total - my) };
}
function readEditor() {
  const f = $('#edit-form');
  if (!f || !D) return;
  const v = (n) => (f.elements[n] ? f.elements[n].value : undefined);
  if (v('total') !== undefined) D.total = parseAmt(v('total'));
  if (v('date')) D.date = v('date');
  if (v('time') !== undefined) D.time = v('time');
  for (const k of ['merchant', 'item', 'memo']) if (v(k) !== undefined) D[k] = v(k).trim();
  for (const k of ['category', 'subcategory', 'method', 'account', 'toAccount']) if (v(k) !== undefined && v(k) !== '__add__') D[k] = v(k);
  if (v('installment') !== undefined) D.installment = Math.max(0, parseAmt(v('installment')));
  if (f.elements.dutchOn) D._dutchOn = f.elements.dutchOn.checked;
  if (v('people') !== undefined) D._people = parseAmt(v('people'));
  if (v('my') !== undefined) D._my = parseAmt(v('my'));
  if (f.elements.settled) D._settled = f.elements.settled.checked;
}
function onEditorInput(e) {
  // 선택 상자·체크박스는 change 이벤트에서 처리 (다시 그릴지 판단해야 해서)
  if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') return;
  readEditor();
  const r = $('#ed-recv');
  if (r) r.textContent = won(dutchCalc().receivable);
  if (e.target.name === 'people' || e.target.name === 'total') {
    const my = $('#edit-form').elements.my;
    if (my && D.total && D._people > 1) my.placeholder = Math.round(D.total / D._people);
  }
}
async function onEditorChange(e) {
  const el = e.target;
  if (el.tagName === 'SELECT' && el.value === '__add__') {
    const name = (prompt('새로 추가할 이름') || '').trim();
    if (!name) { renderEditor(); return; }
    const n = el.name;
    if (n === 'category') {
      if (!catNames(D.type).includes(name)) catList(D.type).push({ name, subs: [] });
      D.category = name; D.subcategory = '';
    } else if (n === 'subcategory') {
      const c = catList(D.type).find((x) => x.name === D.category);
      if (c && !c.subs.includes(name)) c.subs.push(name);
      D.subcategory = name;
    } else if (n === 'method') {
      if (!S.settings.methods.includes(name)) S.settings.methods.push(name);
      D.method = name;
    } else if (n === 'account' || n === 'toAccount') {
      if (!S.settings.accounts.includes(name)) S.settings.accounts.push(name);
      D[n] = name;
    }
    await saveSettings();
    readEditorExcept(n);
    renderEditor();
    return;
  }
  const before = { category: D.category, method: D.method, dutch: D._dutchOn };
  readEditor();
  if (el.name === 'category' && before.category !== D.category) { D.subcategory = ''; renderEditor(); }
  else if (el.name === 'method' && (before.method === '신용카드') !== (D.method === '신용카드')) renderEditor();
  else if (el.name === 'dutchOn' && before.dutch !== D._dutchOn) renderEditor();
}
function readEditorExcept(name) {
  const keep = D[name];
  readEditor();
  D[name] = keep;
}

async function saveEditor() {
  readEditor();
  if (!D.total) { toast('금액을 입력해 주세요'); return; }
  const t = D;
  if (t.type === 'expense' && t._dutchOn && t._people > 1 && t.total > 0) {
    const { my, receivable } = dutchCalc();
    t.myShare = my;
    t.dutch = { people: t._people, receivable, settled: !!t._settled };
  } else {
    t.myShare = t.total;
    t.dutch = null;
  }
  if (t.type !== 'expense') t.installment = 0;
  if (t.type !== 'transfer') t.toAccount = '';
  if (!catNames(t.type).includes(t.category)) t.category = fallbackCat(t.type);
  if (t.subcategory && !subsOf(t.type, t.category).includes(t.subcategory)) t.subcategory = '';
  const changed = !ORIG || ORIG.category !== t.category || ORIG.subcategory !== t.subcategory || ORIG.merchant !== t.merchant || ORIG.type !== t.type || ORIG.status !== 'ok';
  const wasPending = ORIG && ORIG.status === 'pending';
  t.status = 'ok';
  delete t.question; delete t.error; delete t.pendingImage;
  for (const k of ['_dutchOn', '_people', '_my', '_settled']) delete t[k];
  if (wasPending && !t.time) t.time = '';
  await saveTx(t);
  if (changed) learnRule(t);
  const isNew = !ORIG;
  closeSheet();
  if (isNew) showResults([t]);
  refreshAll();
  toast('저장했어요');
}

/* ---------------- 백업 / 내보내기 ---------------- */
async function deliverFile(name, mime, content) {
  const blob = new Blob([content], { type: mime });
  try {
    const file = new File([blob], name, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return true;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return false;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`; };

async function backup() {
  const data = {
    app: 'ai-gagyebu', version: 1, exportedAt: new Date().toISOString(),
    transactions: S.tx.map((t) => { const c = { ...t }; delete c.pendingImage; return c; }),
    settings: { ...S.settings, apiKey: '' },
  };
  const ok = await deliverFile(`가계부_백업_${stamp()}.json`, 'application/json', JSON.stringify(data));
  if (ok) {
    S.settings.lastBackup = Date.now();
    await saveSettings();
    refreshAll();
    toast('백업 파일을 만들었어요');
  }
}

async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { toast('백업 파일을 읽을 수 없어요'); return; }
  if (!data || data.app !== 'ai-gagyebu' || !Array.isArray(data.transactions)) { toast('이 앱의 백업 파일이 아니에요'); return; }
  if (!confirm(`백업의 기록 ${data.transactions.length}건으로 지금 기록 ${S.tx.length}건을 바꿀까요?\n지금 기록은 사라져요.`)) return;
  await DB.clear();
  S.tx = [];
  for (const t of data.transactions) { if (t && t.id && t.date) { await DB.put(t); S.tx.push(t); } }
  const keepKey = S.settings.apiKey;
  S.settings = Object.assign(defaultSettings(), data.settings || {}, { apiKey: keepKey });
  await saveSettings();
  lastResultIds = [];
  refreshAll();
  renderSettings();
  toast(`${S.tx.length}건을 불러왔어요`);
}

async function exportCSV() {
  const head = ['날짜', '시간', '유형', '카테고리', '소분류', '사용처', '내용', '결제수단', '출금/입금 계좌', '받는 곳', '결제 총액', '내 몫(분석 금액)', '더치 인원', '정산받을 돈', '정산 완료', '할부', '메모', '상태', '원문'];
  const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [...S.tx].filter(counted).sort((a, b) => sortDesc(b, a)).map((t) => [
    t.date, t.time, TYPE_LABEL[t.type], t.category, t.subcategory, t.merchant, t.item, t.method, t.account, t.toAccount,
    t.total, amtOf(t), t.dutch ? t.dutch.people : '', t.dutch ? t.dutch.receivable : '', t.dutch ? (t.dutch.settled ? 'Y' : 'N') : '',
    t.installment || '', t.memo, t.status === 'review' ? '확인 필요' : '', t.raw,
  ].map(q).join(','));
  await deliverFile(`가계부_${stamp()}.csv`, 'text/csv;charset=utf-8', '\uFEFF' + [head.join(','), ...rows].join('\r\n'));
}

/* ---------------- 이미지 ---------------- */
function loadImageResized(file, max = 1568) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight;
      const sc = Math.min(1, max / Math.max(w, h));
      w = Math.round(w * sc); h = Math.round(h * sc);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진을 읽을 수 없어요')); };
    img.src = url;
  });
}

/* ---------------- 음성 ---------------- */
let recog = null;
function toggleMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('#mic-btn');
  if (!SR) return;
  if (recog) { recog.stop(); return; }
  const q = $('#q');
  const base = q.value ? q.value.trimEnd() + ' ' : '';
  recog = new SR();
  recog.lang = 'ko-KR';
  recog.interimResults = true;
  recog.continuous = false;
  recog.onresult = (e) => {
    let s = '';
    for (const r of e.results) s += r[0].transcript;
    q.value = base + s;
  };
  recog.onerror = (e) => { if (e.error === 'not-allowed') toast('마이크 권한을 허용해 주세요. 키보드의 마이크 버튼으로도 말할 수 있어요'); };
  recog.onend = () => { recog = null; btn && btn.classList.remove('listening'); };
  btn && btn.classList.add('listening');
  try { recog.start(); } catch (e) { recog = null; btn && btn.classList.remove('listening'); }
}

/* ---------------- 화면 전환 / 이벤트 ---------------- */
let currentTab = 'home';
function showTab(tab) {
  currentTab = tab;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab));
  $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'list') renderList();
  if (tab === 'stats') renderStats();
  if (tab === 'settings') renderSettings();
  if (tab === 'home') updateHome();
  window.scrollTo(0, 0);
}
function refreshAll() {
  updateHome();
  renderResults();
  if (currentTab === 'list') renderList();
  if (currentTab === 'stats') renderStats();
}

document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-close-sheet]')) { closeSheet(); return; }
  const tabBtn = e.target.closest('#tabbar button');
  if (tabBtn) { showTab(tabBtn.dataset.tab); return; }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const id = el.dataset.id;
  switch (a) {
    case 'send': doSend(); break;
    case 'photo': $('#photo-input').click(); break;
    case 'paste': {
      try {
        const txt = await navigator.clipboard.readText();
        if (!txt) { toast('클립보드가 비어 있어요'); break; }
        const q = $('#q'); q.value = txt; q.dispatchEvent(new Event('input')); q.focus();
      } catch (err) { toast('입력창을 길게 눌러 붙여넣기 해주세요'); $('#q').focus(); }
      break;
    }
    case 'mic': toggleMic(); break;
    case 'manual': openEditor(null); break;
    case 'edit': { const t = S.tx.find((x) => x.id === id); if (t) openEditor(t); break; }
    case 'delete': {
      if (!confirm('이 기록을 삭제할까요?')) break;
      await removeTx(id);
      lastResultIds = lastResultIds.filter((x) => x !== id);
      refreshAll(); toast('삭제했어요');
      break;
    }
    case 'dismiss-results': lastResultIds = []; renderResults(); break;
    case 'dismiss': {
      e.stopPropagation();
      S.settings.dismissed = { ...(S.settings.dismissed || {}), [el.dataset.key]: true };
      await saveSettings(); updateHome();
      break;
    }
    case 'install':
      if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; updateHome(); }
      break;
    case 'goto': showTab(el.dataset.tab); break;
    case 'goto-filter': L.filter = el.dataset.filter; showTab('list'); break;
    case 'retry-pending': processPending(); break;
    case 'backup': backup(); break;
    case 'import': $('#import-input').click(); break;
    case 'export-csv': exportCSV(); break;
    case 'wipe': {
      if (!confirm('모든 기록을 삭제할까요? 되돌릴 수 없어요.')) break;
      if (!confirm('정말 삭제할까요? 백업 파일이 없다면 복구할 수 없어요.')) break;
      await DB.clear(); S.tx = []; lastResultIds = [];
      refreshAll(); renderSettings(); toast('모든 기록을 삭제했어요');
      break;
    }
    case 'list-month': L.month = addMonths(L.month, +el.dataset.d); if (L.month > curMonth()) L.month = curMonth(); renderList(); break;
    case 'list-filter': L.filter = el.dataset.filter; renderList(); break;
    case 'stats-mode': ST.mode = el.dataset.mode; renderStats(); break;
    case 'stats-month': ST.month = addMonths(ST.month, +el.dataset.d); if (ST.month > curMonth()) ST.month = curMonth(); renderStats(); break;
    case 'stats-year': ST.year = Math.min(new Date().getFullYear(), ST.year + +el.dataset.d); renderStats(); break;
    case 'toggle-cat': ST.open[el.dataset.cat] = !ST.open[el.dataset.cat]; renderStats(); break;
    case 'save-ai': {
      S.settings.apiKey = $('#set-key').value.trim();
      S.settings.model = $('#set-model').value.trim() || 'claude-haiku-5-5';
      await saveSettings(); toast('저장했어요'); updateHome(); processPending();
      break;
    }
    case 'test-ai': {
      S.settings.apiKey = $('#set-key').value.trim();
      S.settings.model = $('#set-model').value.trim() || 'claude-haiku-5-5';
      await saveSettings();
      if (!S.settings.apiKey) { toast('API 키를 먼저 넣어주세요'); break; }
      el.disabled = true; el.textContent = '확인 중…';
      try {
        await callClaude({ model: S.settings.model, max_tokens: 5, messages: [{ role: 'user', content: '안녕' }] });
        toast('연결됐어요 ✓');
      } catch (err) { toast(err.message); }
      el.disabled = false; el.textContent = '연결 테스트';
      break;
    }
    case 'set-cat-type': SET.catType = el.dataset.type; renderSettings(); break;
    case 'cat-add': {
      const name = (prompt(`새 ${TYPE_LABEL[SET.catType]} 카테고리 이름`) || '').trim();
      if (!name) break;
      if (catNames(SET.catType).includes(name)) { toast('이미 있는 이름이에요'); break; }
      catList(SET.catType).push({ name, subs: [] });
      await saveSettings(); renderSettings();
      break;
    }
    case 'cat-rename': {
      const c = catList(SET.catType)[+el.dataset.i];
      const name = (prompt('새 이름', c.name) || '').trim();
      if (!name || name === c.name) break;
      if (catNames(SET.catType).includes(name)) { toast('이미 있는 이름이에요'); break; }
      const old = c.name;
      c.name = name;
      for (const t of S.tx) if (t.type === SET.catType && t.category === old) { t.category = name; await DB.put(t); }
      for (const r of Object.values(S.settings.rules)) if (r.type === SET.catType && r.category === old) r.category = name;
      await saveSettings(); renderSettings(); toast('기존 기록도 함께 바꿨어요');
      break;
    }
    case 'cat-del': {
      const list = catList(SET.catType);
      const c = list[+el.dataset.i];
      const used = S.tx.filter((t) => t.type === SET.catType && t.category === c.name).length;
      if (list.length <= 1) { toast('카테고리가 하나는 있어야 해요'); break; }
      if (!confirm(`'${c.name}' 카테고리를 목록에서 뺄까요?${used ? `\n이미 기록된 ${used}건은 이름이 그대로 남아요.` : ''}`)) break;
      list.splice(+el.dataset.i, 1);
      for (const [k, r] of Object.entries(S.settings.rules)) if (r.type === SET.catType && r.category === c.name) delete S.settings.rules[k];
      await saveSettings(); renderSettings();
      break;
    }
    case 'sub-add': {
      const c = catList(SET.catType)[+el.dataset.i];
      const name = (prompt(`'${c.name}'에 추가할 소분류`) || '').trim();
      if (!name || c.subs.includes(name)) break;
      c.subs.push(name);
      await saveSettings(); renderSettings();
      break;
    }
    case 'sub-del': {
      const c = catList(SET.catType)[+el.dataset.i];
      c.subs.splice(+el.dataset.si, 1);
      await saveSettings(); renderSettings();
      break;
    }
    case 'list-add': {
      const kind = el.dataset.kind;
      const name = (prompt(kind === 'methods' ? '추가할 결제수단' : '추가할 카드·계좌 별칭 (번호 말고 이름만)') || '').trim();
      if (!name || S.settings[kind].includes(name)) break;
      S.settings[kind].push(name);
      await saveSettings(); renderSettings();
      break;
    }
    case 'list-del': {
      const kind = el.dataset.kind;
      S.settings[kind].splice(+el.dataset.i, 1);
      await saveSettings(); renderSettings();
      break;
    }
    case 'rule-del': delete S.settings.rules[el.dataset.key]; await saveSettings(); renderSettings(); break;
    case 'ed-type': {
      readEditor();
      const ty = el.dataset.type;
      if (ty !== D.type) { D.type = ty; D.category = catNames(ty)[0] || fallbackCat(ty); D.subcategory = ''; if (ty !== 'expense') D._dutchOn = false; }
      renderEditor();
      break;
    }
    case 'ed-save': saveEditor(); break;
    case 'ed-delete': {
      if (!confirm('이 기록을 삭제할까요?')) break;
      const did = D.id;
      closeSheet();
      await removeTx(did);
      lastResultIds = lastResultIds.filter((x) => x !== did);
      refreshAll(); toast('삭제했어요');
      break;
    }
    case 'ed-refund': {
      const src = S.tx.find((x) => x.id === D.id);
      if (!src) break;
      const amt = parseAmt(prompt('환불·취소된 금액', src.myShare) || '');
      if (!amt) break;
      const r = newTx({
        type: 'expense', date: todayStr(), time: nowTime(), total: -Math.abs(amt), myShare: -Math.abs(amt),
        category: src.category, subcategory: src.subcategory, merchant: src.merchant, item: (src.item ? src.item + ' ' : '') + '환불',
        method: src.method, account: src.account, refundOf: src.id, source: 'manual',
      });
      await saveTx(r);
      closeSheet(); showResults([r]); refreshAll(); toast('환불을 기록했어요');
      break;
    }
    default: break;
  }
});

$('#photo-input').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = await loadImageResized(f);
    const q = $('#q');
    const ok = await submitInput(q.value, data);
    if (ok) { q.value = ''; q.style.height = 'auto'; }
  } catch (err) { toast(err.message); }
});
$('#import-input').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (f) importBackup(f);
});

window.addEventListener('online', () => { processPending(); updateHome(); });
window.addEventListener('offline', () => updateHome());
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; updateHome(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    // 날짜가 바뀌었을 수 있으니 다시 그림
    if (L.month > curMonth() || ST.month > curMonth()) { L.month = curMonth(); ST.month = curMonth(); }
    refreshAll();
    processPending();
  }
});

/* ---------------- 시작 ---------------- */
async function init() {
  try {
    await DB.open();
    const saved = await DB.getKV('settings');
    if (saved) S.settings = Object.assign(defaultSettings(), saved);
    else await saveSettings();
    S.tx = await DB.all();
  } catch (e) {
    document.body.innerHTML = `<div style="padding:40px 20px;text-align:center">저장소를 열 수 없어요.<br><small>${esc(e.message || e)}</small><br><br>개인정보 보호(시크릿) 모드에서는 동작하지 않을 수 있어요.</div>`;
    return;
  }
  initHome();
  updateHome();
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch (e) { /* ignore */ }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  processPending();
}
init();
