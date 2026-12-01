/* =========================================================
 * MINI OZ 아바타 시스템 v3
 * - 아바타 = JSON 스펙 (스타일·체형·종족·머리·귀·눈·입·의상·모자·소품·색)
 * - 스펙은 AI(supabase/functions/avatar-gen: Gemini 또는 Claude)나 로컬 키워드 생성기, 수동 편집으로 만들고
 *   Three.js로 조립한다.
 * - 스타일: chibi(툰+컬러 외곽선) / flat(무광 단색) / anime(2단 셀 셰이딩+진한 선, 큰 눈) / pixel(8비트 블록)
 * - 체형: chibi(2등신) / normal(4등신) / tall(6~7등신 롱다리)
 * ========================================================= */
import * as THREE from 'three';

export const SPECIES = [
  { id: 'rabbit', label: '토끼' }, { id: 'cat', label: '고양이' }, { id: 'bear', label: '곰' }, { id: 'fox', label: '여우' },
  { id: 'dog', label: '강아지' }, { id: 'mouse', label: '쥐' }, { id: 'squirrel', label: '다람쥐' }, { id: 'bird', label: '새' },
  { id: 'frog', label: '개구리' }, { id: 'sheep', label: '양' }, { id: 'robot', label: '로봇' }, { id: 'ghost', label: '유령' },
  { id: 'human', label: '사람' }, { id: 'dragon', label: '용' },
];
export const OPTIONS = {
  style: [{ id: 'chibi', label: '치비 툰' }, { id: 'flat', label: '플랫' }, { id: 'anime', label: '아니메' }, { id: 'pixel', label: '8비트' }],
  body: [{ id: 'chibi', label: '2등신' }, { id: 'normal', label: '4등신' }, { id: 'tall', label: '롱다리' }],
  head: [{ id: 'round', label: '동그란' }, { id: 'wide', label: '넓적한' }, { id: 'tall', label: '길쭉한' }],
  ears: [
    { id: 'auto', label: '종족 기본' }, { id: 'none', label: '없음' }, { id: 'cat', label: '고양이' }, { id: 'bunny', label: '토끼' },
    { id: 'bear', label: '곰' }, { id: 'fox', label: '여우' }, { id: 'mouse', label: '쥐' }, { id: 'floppy', label: '늘어진' },
    { id: 'antenna', label: '안테나' }, { id: 'horn', label: '뿔' },
  ],
  eyes: [
    { id: 'half', label: '반달' }, { id: 'sparkle', label: '반짝' }, { id: 'calm', label: '차분' }, { id: 'wink', label: '윙크' },
    { id: 'dot', label: '점눈' }, { id: 'sharp', label: '날카로운' }, { id: 'sleepy', label: '졸린' },
  ],
  mouth: [
    { id: 'smile', label: '미소' }, { id: 'open', label: '활짝' }, { id: 'cat', label: 'ω' }, { id: 'beak', label: '부리' },
    { id: 'teeth', label: '이빨' }, { id: 'flat', label: '무표정' },
  ],
  top: [
    { id: 'none', label: '없음' }, { id: 'jacket', label: '재킷' }, { id: 'hoodie', label: '후드' }, { id: 'vest', label: '조끼' },
    { id: 'cape', label: '망토' }, { id: 'robe', label: '로브' }, { id: 'scarf', label: '목도리' },
  ],
  hat: [
    { id: 'none', label: '없음' }, { id: 'cap', label: '캡모자' }, { id: 'witch', label: '마법사 모자' }, { id: 'crown', label: '왕관' },
    { id: 'beanie', label: '비니' }, { id: 'helmet', label: '헬멧' }, { id: 'flower', label: '꽃핀' },
  ],
  faceAcc: [
    { id: 'none', label: '없음' }, { id: 'goggles', label: '고글' }, { id: 'glasses', label: '안경' },
    { id: 'sunglasses', label: '선글라스' }, { id: 'mask', label: '마스크' },
  ],
  extras: [
    { id: 'headphones', label: '헤드폰' }, { id: 'belt', label: '챔피언 벨트' }, { id: 'wings', label: '날개' }, { id: 'tail', label: '꼬리' },
    { id: 'halo', label: '헤일로' }, { id: 'star', label: '별 배지' }, { id: 'bowtie', label: '나비넥타이' }, { id: 'backpack', label: '가방' },
    { id: 'sparkle', label: '반짝이' }, { id: 'orbit', label: '궤도 구슬' },
  ],
};
export const COLORS = [
  '#ffffff', '#f4efe6', '#92d9e8', '#3b6fd8', '#de647a', '#e94b3c', '#f7a8c4', '#ffb38a',
  '#fae587', '#7fdc9a', '#2af786', '#b9a7f5', '#8a5a3c', '#5b5f73', '#2c2c3a',
];
export const MAX_EXTRAS = 4;

// AI 구조화 출력용 JSON 스키마 (supabase/functions/avatar-gen 과 동일하게 유지)
const ids = (list) => list.map((o) => o.id);
export const SPEC_SCHEMA = {
  type: 'object',
  properties: {
    style: { type: 'string', enum: ids(OPTIONS.style) },
    body: { type: 'string', enum: ids(OPTIONS.body) },
    species: { type: 'string', enum: ids(SPECIES) },
    head: { type: 'string', enum: ids(OPTIONS.head) },
    ears: { type: 'string', enum: ids(OPTIONS.ears) },
    eyes: { type: 'string', enum: ids(OPTIONS.eyes) },
    mouth: { type: 'string', enum: ids(OPTIONS.mouth) },
    top: { type: 'string', enum: ids(OPTIONS.top) },
    hat: { type: 'string', enum: ids(OPTIONS.hat) },
    faceAcc: { type: 'string', enum: ids(OPTIONS.faceAcc) },
    extras: { type: 'array', items: { type: 'string', enum: ids(OPTIONS.extras) } },
    bodyColor: { type: 'string', description: '#rrggbb' },
    outfitColor: { type: 'string', description: '#rrggbb' },
    accentColor: { type: 'string', description: '#rrggbb' },
    nickname: { type: 'string' },
    status: { type: 'string' },
  },
  required: ['style', 'body', 'species', 'head', 'ears', 'eyes', 'mouth', 'top', 'hat', 'faceAcc', 'extras', 'bodyColor', 'outfitColor', 'accentColor', 'nickname', 'status'],
  additionalProperties: false,
};

/* ---------- 그림 아바타: 올린 그림을 메시로 변형해 움직이게 함 (간이 Live2D) ----------
 * rig(그림 좌표, 0~1, y는 위→아래): eyes [[x,y,r],[x,y,r]] (r = 그림 높이 대비 반지름), mouth [x,y,w,h], neck(머리/몸 경계 y)
 * - 정점 셰이더: 숨쉬기, 목을 축으로 머리 기울이기, 위쪽(머리카락·귀) 흔들림, 걸을 때 출렁임
 * - 픽셀 셰이더: 눈 영역을 위아래로 접어 깜빡임, 입 영역을 늘려 말하기
 */
export const DEFAULT_RIG = { eyes: [[0.42, 0.24, 0.028], [0.58, 0.24, 0.028]], mouth: [0.5, 0.31, 0.07, 0.022], neck: 0.4 };
const clamp01 = (v, d) => (Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : d);
export function normalizeRig(r) {
  if (!r || !Array.isArray(r.eyes)) return null;
  const eye = (e, d) => (Array.isArray(e) ? [clamp01(e[0], d[0]), clamp01(e[1], d[1]), Math.min(0.15, Math.max(0.005, +e[2] || d[2]))] : d);
  const m = Array.isArray(r.mouth) ? r.mouth : DEFAULT_RIG.mouth;
  return {
    eyes: [eye(r.eyes[0], DEFAULT_RIG.eyes[0]), eye(r.eyes[1], DEFAULT_RIG.eyes[1])],
    mouth: [clamp01(m[0], 0.5), clamp01(m[1], 0.31), Math.min(0.4, Math.max(0.01, +m[2] || 0.07)), Math.min(0.2, Math.max(0.005, +m[3] || 0.022))],
    neck: Math.min(0.9, Math.max(0.1, clamp01(r.neck, DEFAULT_RIG.neck))),
  };
}

const HEX = /^#[0-9a-fA-F]{6}$/;
// 이미지 아바타: 우리 Supabase Storage 의 공개 URL 이나 (로컬 모드) PNG data URL 만 허용
let IMAGE_ORIGIN = null;
export function setImageOrigin(prefix) { IMAGE_ORIGIN = prefix || null; }
function normalizeImage(img) {
  if (!img || typeof img.url !== 'string') return null;
  const okUrl = (IMAGE_ORIGIN && img.url.startsWith(IMAGE_ORIGIN) && /^[\w/.-]+\.png$/.test(img.url.slice(IMAGE_ORIGIN.length)))
    || (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(img.url) && img.url.length < 700000);
  const w = Number(img.w), h = Number(img.h);
  if (!okUrl || !(w > 0 && h > 0 && w <= 2048 && h <= 2048)) return null;
  return { url: img.url, w: Math.round(w), h: Math.round(h), rig: normalizeRig(img.rig) || DEFAULT_RIG };
}
const pickOf = (list, v, d) => (list.some((o) => o.id === v) ? v : d);
const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];

// 어떤 입력이 와도 안전한 스펙으로 정리 (네트워크·AI·붙여넣기 모두 이 함수를 거침)
export function normalizeSpec(s = {}) {
  const extras = Array.isArray(s.extras) ? [...new Set(s.extras.filter((e) => OPTIONS.extras.some((o) => o.id === e)))].slice(0, MAX_EXTRAS) : [];
  return {
    v: 3,
    style: pickOf(OPTIONS.style, s.style, 'chibi'),
    body: pickOf(OPTIONS.body, s.body, 'chibi'),
    species: pickOf(SPECIES, s.species, 'rabbit'),
    head: pickOf(OPTIONS.head, s.head, 'round'),
    ears: pickOf(OPTIONS.ears, s.ears, 'auto'),
    eyes: pickOf(OPTIONS.eyes, s.eyes, 'half'),
    mouth: pickOf(OPTIONS.mouth, s.mouth, 'smile'),
    top: pickOf(OPTIONS.top, s.top, 'none'),
    hat: pickOf(OPTIONS.hat, s.hat, 'none'),
    faceAcc: pickOf(OPTIONS.faceAcc, s.faceAcc, 'none'),
    extras,
    bodyColor: HEX.test(s.bodyColor || '') ? s.bodyColor.toLowerCase() : '#ffffff',
    outfitColor: HEX.test(s.outfitColor || '') ? s.outfitColor.toLowerCase() : '#e94b3c',
    accentColor: HEX.test(s.accentColor || '') ? s.accentColor.toLowerCase() : '#fae587',
    image: normalizeImage(s.image),
  };
}

// 예전(v1) 프로필 → 스펙
export function legacyToSpec(p = {}) {
  const sp = { cat: 'cat', bunny: 'rabbit', antenna: 'robot', horn: 'dragon', none: 'bear' }[p.ear] || 'rabbit';
  const aura = ['halo', 'sparkle', 'orbit'].includes(p.aura) ? [p.aura] : [];
  return normalizeSpec({ species: sp, eyes: p.face === 'calm' ? 'calm' : p.face || 'half', bodyColor: p.color, extras: aura, outfitColor: '#92d9e8' });
}

export function randomSpec() {
  const extras = [...new Set([rnd(ids(OPTIONS.extras)), Math.random() < 0.5 ? rnd(ids(OPTIONS.extras)) : null].filter(Boolean))];
  return normalizeSpec({
    style: rnd(ids(OPTIONS.style)), body: rnd(ids(OPTIONS.body)),
    species: rnd(ids(SPECIES)), head: rnd(ids(OPTIONS.head)), ears: 'auto', eyes: rnd(ids(OPTIONS.eyes)), mouth: rnd(['smile', 'open', 'cat', 'teeth', 'flat']),
    top: rnd(ids(OPTIONS.top)), hat: Math.random() < 0.45 ? rnd(ids(OPTIONS.hat)) : 'none', faceAcc: Math.random() < 0.35 ? rnd(ids(OPTIONS.faceAcc)) : 'none',
    extras, bodyColor: rnd(COLORS), outfitColor: rnd(COLORS), accentColor: rnd(COLORS),
  });
}

/* ---------- 로컬 키워드 생성기 (AI 서버가 없을 때) ---------- */
const COLOR_WORDS = [
  [/흰|하얀|하양|white|snow/i, '#ffffff'], [/크림|아이보리|beige|cream/i, '#f4efe6'], [/하늘|sky|cyan|시안/i, '#92d9e8'],
  [/파란|파랑|blue|navy|남색/i, '#3b6fd8'], [/코랄|coral/i, '#de647a'], [/빨간|빨강|붉은|red/i, '#e94b3c'],
  [/분홍|핑크|pink/i, '#f7a8c4'], [/주황|오렌지|orange/i, '#ffb38a'], [/노란|노랑|금색|황금|yellow|gold/i, '#fae587'],
  [/초록|녹색|green/i, '#7fdc9a'], [/민트|mint/i, '#2af786'], [/보라|purple|violet|라벤더/i, '#b9a7f5'],
  [/갈색|브라운|brown/i, '#8a5a3c'], [/회색|그레이|gray|grey/i, '#5b5f73'], [/검은|검정|까만|black/i, '#2c2c3a'],
];
const SPECIES_WORDS = [
  [/토끼|rabbit|bunny/i, 'rabbit'], [/고양이|냥|cat|kitty/i, 'cat'], [/곰|bear|판다|panda/i, 'bear'], [/여우|fox/i, 'fox'],
  [/강아지|개|멍|dog|puppy/i, 'dog'], [/쥐|햄스터|mouse|hamster/i, 'mouse'], [/다람쥐|squirrel/i, 'squirrel'],
  [/새|병아리|펭귄|오리|부엉|bird|penguin|duck|owl/i, 'bird'], [/개구리|frog/i, 'frog'], [/양|sheep|lamb/i, 'sheep'],
  [/로봇|기계|robot|android/i, 'robot'], [/유령|귀신|ghost/i, 'ghost'], [/용|드래곤|공룡|dragon|dino/i, 'dragon'],
  [/사람|소녀|소년|아이|학생|human|girl|boy|person/i, 'human'],
];
const ITEM_WORDS = [
  ['style', /8비트|8bit|픽셀|도트|레트로|복셀|pixel|voxel|retro/i, 'pixel'], ['style', /아니메|애니|만화|anime|manga/i, 'anime'],
  ['style', /플랫|flat|미니멀|minimal/i, 'flat'], ['style', /치비|chibi|sd/i, 'chibi'],
  ['body', /롱다리|길쭉|키 ?큰|늘씬|8등신|7등신|6등신|모델|tall|long/i, 'tall'], ['body', /4등신|5등신|보통 체형|normal/i, 'normal'], ['body', /2등신|3등신|아기|꼬마|baby/i, 'chibi'],
  ['top', /재킷|자켓|점퍼|jacket/i, 'jacket'], ['top', /후드|hood/i, 'hoodie'], ['top', /조끼|vest/i, 'vest'], ['top', /망토|cape|cloak/i, 'cape'],
  ['top', /로브|기모노|한복|robe|kimono/i, 'robe'], ['top', /목도리|스카프|scarf/i, 'scarf'],
  ['hat', /마법사|마녀|witch|wizard/i, 'witch'], ['hat', /왕관|crown|왕|king|queen/i, 'crown'], ['hat', /비니|beanie/i, 'beanie'],
  ['hat', /헬멧|helmet|우주/i, 'helmet'], ['hat', /꽃|flower/i, 'flower'], ['hat', /모자|캡|cap/i, 'cap'],
  ['faceAcc', /고글|goggle/i, 'goggles'], ['faceAcc', /선글라스|sunglass/i, 'sunglasses'], ['faceAcc', /안경|glasses/i, 'glasses'],
  ['faceAcc', /마스크|복면|닌자|mask|ninja/i, 'mask'],
  ['extras', /헤드폰|헤드셋|headphone|dj/i, 'headphones'], ['extras', /벨트|챔피언|격투|belt|champion/i, 'belt'],
  ['extras', /날개|wing/i, 'wings'], ['extras', /꼬리|tail/i, 'tail'], ['extras', /헤일로|천사|halo|angel/i, 'halo'],
  ['extras', /별|star/i, 'star'], ['extras', /넥타이|나비|bow/i, 'bowtie'], ['extras', /가방|백팩|bag|backpack/i, 'backpack'],
  ['extras', /반짝이|sparkle|glitter/i, 'sparkle'], ['extras', /궤도|구슬|orbit/i, 'orbit'],
  ['eyes', /졸린|sleepy/i, 'sleepy'], ['eyes', /날카|시크|쿨|무서|sharp|cool/i, 'sharp'], ['eyes', /윙크|wink/i, 'wink'],
  ['eyes', /반짝|초롱|sparkl/i, 'sparkle'], ['eyes', /차분|calm/i, 'calm'], ['eyes', /점눈|dot/i, 'dot'],
  ['mouth', /이빨|뻐드렁|teeth/i, 'teeth'], ['mouth', /활짝|크게 웃|laugh/i, 'open'], ['mouth', /무표정|시크|flat/i, 'flat'],
  ['head', /넓적|wide/i, 'wide'], ['head', /길쭉한 머리|tall head/i, 'tall'],
];
const ITEM_COLOR_RE = /(재킷|자켓|점퍼|후드|조끼|망토|로브|기모노|한복|목도리|스카프|jacket|hoodie|vest|cape|robe|scarf)/i;
const SPECIES_DEFAULT_COLOR = { rabbit: '#ffffff', cat: '#ffb38a', bear: '#8a5a3c', fox: '#ffb38a', dog: '#f4efe6', mouse: '#5b5f73', squirrel: '#8a5a3c', bird: '#fae587', frog: '#7fdc9a', sheep: '#f4efe6', robot: '#92d9e8', ghost: '#ffffff', human: '#2c2c3a', dragon: '#7fdc9a' };

export function localGenerate(prompt = '') {
  const text = String(prompt).slice(0, 200);
  const base = randomSpec();
  const out = { ...base, style: 'chibi', body: 'chibi', extras: [] };
  const sp = SPECIES_WORDS.find(([re]) => re.test(text)); if (sp) out.species = sp[1];
  out.bodyColor = SPECIES_DEFAULT_COLOR[out.species] || base.bodyColor;
  const seen = new Set();
  for (const [key, re, val] of ITEM_WORDS) {
    if (!re.test(text)) continue;
    if (key === 'extras') { if (!out.extras.includes(val)) out.extras.push(val); } else if (!seen.has(key)) { out[key] = val; seen.add(key); }
  }
  if (!seen.has('top')) out.top = base.top;
  // 색: "빨간 재킷"처럼 옷 앞에 온 색은 옷 색, 나머지 첫 색은 몸 색
  const tokens = text.split(/[\s,]+/);
  let bodySet = false;
  tokens.forEach((tok, i) => {
    const c = COLOR_WORDS.find(([re]) => re.test(tok)); if (!c) return;
    const next = tokens.slice(i, i + 2).join(' ');
    if (ITEM_COLOR_RE.test(next)) out.outfitColor = c[1];
    else if (!bodySet) { out.bodyColor = c[1]; bodySet = true; } else out.accentColor = c[1];
  });
  if (!out.extras.length) out.extras = base.extras.slice(0, 1);
  const label = SPECIES.find((s) => s.id === out.species).label;
  return { ...normalizeSpec(out), nickname: `${label}${Math.floor(Math.random() * 90 + 10)}`, status: text ? text.slice(0, 30) : '' };
}

/* =========================================================
 * 얼굴 텍스처 (스타일별)
 * ========================================================= */
const INK = '#33415c';
// 치비·플랫 공용 얼굴 (r=1 기준 좌표)
function drawFaceToon(c, eyes, mouth, r, blink, blush = true) {
  c.strokeStyle = INK; c.fillStyle = INK; c.lineWidth = r * 0.09; c.lineCap = 'round'; c.lineJoin = 'round';
  const ex = r * 0.34, ey = -r * 0.05;
  const line = (x) => { c.beginPath(); c.moveTo(x - r * 0.12, ey); c.lineTo(x + r * 0.12, ey); c.stroke(); };
  for (const s of [-1, 1]) {
    const x = s * ex;
    if (blink && !['half', 'sleepy'].includes(eyes)) { line(x); continue; }
    if (eyes === 'half') { c.beginPath(); c.arc(x, ey + r * 0.06, r * 0.14, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); }
    else if (eyes === 'calm') { c.beginPath(); c.arc(x, ey - r * 0.02, r * 0.13, Math.PI * 0.15, Math.PI * 0.85); c.stroke(); }
    else if (eyes === 'sleepy') { c.beginPath(); c.arc(x, ey - r * 0.06, r * 0.13, Math.PI * 0.1, Math.PI * 0.9); c.stroke(); line(x); }
    else if (eyes === 'wink' && s === 1) { c.beginPath(); c.moveTo(x - r * 0.12, ey - r * 0.1); c.lineTo(x + r * 0.08, ey); c.lineTo(x - r * 0.12, ey + r * 0.1); c.stroke(); }
    else if (eyes === 'dot') { c.beginPath(); c.arc(x, ey, r * 0.065, 0, Math.PI * 2); c.fill(); }
    else if (eyes === 'sharp') {
      c.beginPath(); c.moveTo(x - s * r * 0.16, ey - r * 0.1); c.lineTo(x + s * r * 0.14, ey - r * 0.02); c.lineTo(x + s * r * 0.08, ey + r * 0.08); c.lineTo(x - s * r * 0.12, ey + r * 0.04); c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x, ey, r * 0.03, 0, Math.PI * 2); c.fill(); c.fillStyle = INK;
    } else {
      c.beginPath(); c.ellipse(x, ey, r * 0.11, r * 0.15, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x + r * 0.04, ey - r * 0.06, r * 0.045, 0, Math.PI * 2); c.fill();
      if (eyes === 'sparkle') { c.beginPath(); c.arc(x - r * 0.04, ey + r * 0.06, r * 0.022, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = INK;
    }
  }
  if (blush) { c.fillStyle = 'rgba(222,100,122,0.35)'; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * r * 0.55, r * 0.2, r * 0.14, r * 0.08, 0, 0, Math.PI * 2); c.fill(); } }
  drawMouth(c, mouth, r, INK);
}
function drawMouth(c, mouth, r, ink) {
  const my = r * 0.2;
  c.strokeStyle = ink; c.fillStyle = ink; c.lineWidth = r * 0.08; c.lineCap = 'round';
  if (mouth === 'smile') { c.beginPath(); c.arc(0, my - r * 0.05, r * 0.1, Math.PI * 0.15, Math.PI * 0.85); c.stroke(); }
  else if (mouth === 'open') {
    c.beginPath(); c.arc(0, my - r * 0.04, r * 0.13, 0, Math.PI); c.closePath(); c.fill();
    c.fillStyle = '#f08a9c'; c.beginPath(); c.arc(0, my + r * 0.05, r * 0.07, Math.PI, 0); c.fill(); c.fillStyle = ink;
  } else if (mouth === 'cat') {
    c.beginPath(); c.arc(-r * 0.06, my - r * 0.04, r * 0.06, 0, Math.PI); c.stroke();
    c.beginPath(); c.arc(r * 0.06, my - r * 0.04, r * 0.06, 0, Math.PI); c.stroke();
  } else if (mouth === 'teeth') {
    c.beginPath(); c.moveTo(-r * 0.16, my - r * 0.05); c.quadraticCurveTo(0, my + r * 0.12, r * 0.16, my - r * 0.05); c.closePath(); c.fill();
    c.fillStyle = '#fff'; c.fillRect(-r * 0.07, my - r * 0.05, r * 0.06, r * 0.07); c.fillRect(r * 0.01, my - r * 0.05, r * 0.06, r * 0.07); c.fillStyle = ink;
  } else if (mouth === 'flat') { c.beginPath(); c.moveTo(-r * 0.08, my); c.lineTo(r * 0.08, my); c.stroke(); }
  c.lineCap = 'butt';
}
// 아니메: 크고 세로로 긴 눈, 홍채 그라데이션 + 하이라이트 2개, 위 속눈썹 라인
function drawFaceAnime(c, eyes, mouth, r, blink, iris) {
  const LINE = '#2b2540';
  const ex = r * 0.33, ey = -r * 0.02;
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const s of [-1, 1]) {
    const x = s * ex;
    const closed = blink || eyes === 'half' || (eyes === 'wink' && s === 1);
    if (closed) {
      c.strokeStyle = LINE; c.lineWidth = r * 0.06; c.beginPath();
      if (eyes === 'half') c.arc(x, ey + r * 0.06, r * 0.14, Math.PI * 1.15, Math.PI * 1.85); else c.arc(x, ey - r * 0.04, r * 0.14, Math.PI * 0.15, Math.PI * 0.85);
      c.stroke(); continue;
    }
    const h = eyes === 'sleepy' ? r * 0.12 : eyes === 'sharp' ? r * 0.15 : eyes === 'calm' ? r * 0.17 : r * 0.21;
    const w = eyes === 'dot' ? r * 0.07 : r * 0.12;
    // 흰자 + 홍채
    c.fillStyle = '#ffffff'; c.beginPath(); c.ellipse(x, ey, w * 1.15, h, 0, 0, Math.PI * 2); c.fill();
    const g = c.createLinearGradient(0, ey - h, 0, ey + h); g.addColorStop(0, '#1d1a33'); g.addColorStop(0.55, iris); g.addColorStop(1, shadeHex(iris, 0.25));
    c.fillStyle = g; c.beginPath(); c.ellipse(x, ey + h * 0.08, w, h * 0.92, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#1d1a33'; c.beginPath(); c.ellipse(x, ey + h * 0.1, w * 0.45, h * 0.45, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffffff'; c.beginPath(); c.ellipse(x + s * w * 0.35, ey - h * 0.35, w * 0.32, h * 0.22, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(x - s * w * 0.3, ey + h * 0.45, w * 0.14, 0, Math.PI * 2); c.fill();
    if (eyes === 'sparkle') { c.beginPath(); c.arc(x + s * w * 0.2, ey + h * 0.1, w * 0.12, 0, Math.PI * 2); c.fill(); }
    // 속눈썹 (위 라인, 바깥쪽 꼬리)
    c.strokeStyle = LINE; c.lineWidth = r * 0.055; c.beginPath();
    c.moveTo(x - s * w * 1.25, ey - h * 0.55); c.quadraticCurveTo(x, ey - h * 1.25, x + s * w * 1.35, ey - h * 0.7); c.lineTo(x + s * w * 1.6, ey - h * 0.95); c.stroke();
    if (eyes === 'sharp') { c.beginPath(); c.moveTo(x - s * w * 1.2, ey - h * 1.5); c.lineTo(x + s * w * 1.1, ey - h * 1.2); c.stroke(); }
    if (eyes === 'sleepy') { c.fillStyle = LINE; c.fillRect(x - w * 1.3, ey - h * 1.05, w * 2.6, h * 0.5); }
  }
  c.fillStyle = 'rgba(240,120,140,0.28)';
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { c.save(); c.translate(s * r * 0.55 + i * r * 0.05 - r * 0.05, r * 0.22); c.rotate(-0.5); c.fillRect(-r * 0.012, -r * 0.05, r * 0.024, r * 0.1); c.restore(); }
  // 아니메 입은 작게
  c.save(); c.scale(0.75, 0.75); drawMouth(c, mouth === 'teeth' ? 'open' : mouth, r, LINE); c.restore();
}
// 8비트: 16x16 픽셀 격자에 찍는 얼굴
function drawFacePixel(c, eyes, mouth, blink, iris) {
  const P = (x, y, w = 1, h = 1, col = '#1b1d26') => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  for (const [x, flip] of [[4, 0], [10, 1]]) {
    if (blink || eyes === 'half' || eyes === 'sleepy' || (eyes === 'wink' && flip)) { P(x, 7, 2, 1); continue; }
    if (eyes === 'dot') { P(x + (flip ? 0 : 1), 6, 1, 1); continue; }
    if (eyes === 'sharp') { P(x, 6, 2, 1); P(x + (flip ? 0 : 1), 7, 1, 1); continue; }
    P(x, 5, 2, 3); P(x + (flip ? 0 : 1), 5, 1, 1, '#ffffff'); if (eyes === 'sparkle') P(x + (flip ? 1 : 0), 7, 1, 1, iris);
  }
  P(2, 9, 2, 1, '#f5a3b5'); P(12, 9, 2, 1, '#f5a3b5');
  if (mouth === 'open') { P(7, 10, 2, 2); P(7, 11, 2, 1, '#f08a9c'); }
  else if (mouth === 'cat') { P(6, 10); P(7, 11); P(8, 10); P(9, 11); P(10, 10); }
  else if (mouth === 'teeth') { P(6, 10, 4, 2); P(7, 10, 2, 1, '#ffffff'); }
  else if (mouth === 'flat') P(7, 10, 2, 1);
  else if (mouth !== 'beak') { P(6, 10); P(7, 11, 2, 1); P(9, 10); }
}
const faceTexCache = new Map();
export function faceTexture(eyes, mouth, blink, style = 'chibi', iris = '#3b6fd8') {
  const key = `${style}:${eyes}:${mouth}:${blink ? 1 : 0}:${style === 'anime' ? iris : ''}`;
  if (faceTexCache.has(key)) return faceTexCache.get(key);
  const c = document.createElement('canvas');
  let t;
  if (style === 'pixel') {
    c.width = c.height = 16; const g = c.getContext('2d'); drawFacePixel(g, eyes, mouth, blink, iris);
    t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  } else {
    c.width = c.height = 256; const g = c.getContext('2d');
    g.translate(128, 128); g.scale(142, 142); // 1.8rad 구간에 얼굴 배치
    if (style === 'anime') drawFaceAnime(g, eyes, mouth, 1, blink, iris); else drawFaceToon(g, eyes, mouth, 1, blink, style !== 'flat');
    t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  }
  t.colorSpace = THREE.SRGBColorSpace;
  faceTexCache.set(key, t); return t;
}

/* =========================================================
 * 재질·외곽선 (스타일별)
 * ========================================================= */
function gradTex(levels) {
  const t = new THREE.DataTexture(new Uint8Array(levels), levels.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
}
const GRAD = { chibi: gradTex([110, 190, 255]), anime: gradTex([150, 255]) };
export function shadeHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + 255 * amt)));
  return `#${[f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const matCache = new Map();
function material(style, color, extra = {}) {
  const key = style + color + JSON.stringify(extra);
  if (matCache.has(key)) return matCache.get(key);
  let m;
  if (style === 'flat') m = new THREE.MeshBasicMaterial({ color, ...extra });
  else if (style === 'pixel') m = new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: color, emissiveIntensity: 0.18, ...extra });
  else m = new THREE.MeshToonMaterial({ color, gradientMap: GRAD[style] || GRAD.chibi, emissive: color, emissiveIntensity: style === 'anime' ? 0.06 : 0.12, ...extra });
  matCache.set(key, m); return m;
}
// 외곽선 색·두께: 치비=몸 색보다 진한 컬러 선, 아니메=진한 남색 얇은 선, 플랫=아주 얇은 톤다운 선, 8비트=검은 선
function lineFor(style, hex) {
  if (style === 'anime') return { color: '#2b2540', k: 1.045 };
  if (style === 'pixel') return { color: '#111318', k: 1.06 };
  if (style === 'flat') return { color: shadeHex(hex, lum(hex) > 0.85 ? -0.12 : -0.2), k: 1.035 };
  return { color: lum(hex) > 0.85 ? '#de647a' : lum(hex) < 0.25 ? '#11131a' : shadeHex(hex, -0.38), k: 1.08 };
}
const outlineCache = new Map();
function outlineMat(color) {
  if (!outlineCache.has(color)) outlineCache.set(color, new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }));
  return outlineCache.get(color);
}

/* ---------- 체형 리그 ---------- */
const RIG = {
  chibi: { headR: 17, torsoR: 10, torsoLen: 7, armR: 3.4, armLen: 8, legR: 4, legLen: 3 },
  normal: { headR: 13, torsoR: 8.5, torsoLen: 15, armR: 2.9, armLen: 16, legR: 3.6, legLen: 15 },
  tall: { headR: 10.5, torsoR: 7.6, torsoLen: 22, armR: 2.5, armLen: 25, legR: 3.2, legLen: 29 },
};
function layout(bodyId) {
  const r = { ...RIG[bodyId] };
  const legTotal = r.legLen + r.legR * 2, torsoTotal = r.torsoLen + r.torsoR * 2;
  const H = legTotal * 0.85 + torsoTotal + r.headR * 1.8;
  r.feetY = -H / 2 - 2;
  r.legY = r.feetY + legTotal / 2;
  r.torsoBottom = r.feetY + legTotal * 0.85;
  r.torsoY = r.torsoBottom + torsoTotal / 2;
  r.torsoTop = r.torsoBottom + torsoTotal;
  r.neckY = r.torsoTop - 1;
  r.headY = r.neckY + r.headR * 0.82;
  r.shoulderY = r.torsoTop - r.torsoR * 0.75;
  r.shoulderX = r.torsoR + r.armR * 0.15;
  r.waistY = r.torsoY - r.torsoLen * 0.35;
  r.chestY = r.torsoY + r.torsoLen * 0.2;
  r.hipY = r.torsoBottom + r.torsoR * 0.6;
  r.legX = r.torsoR * 0.48;
  r.hs = r.headR / 17; // 머리 소품은 머리 반지름 17 기준으로 만들고 이 비율로 줄임
  return r;
}

const DEFAULT_EARS = { rabbit: 'bunny', cat: 'cat', bear: 'bear', fox: 'fox', dog: 'floppy', mouse: 'mouse', squirrel: 'fox', bird: 'none', frog: 'none', sheep: 'floppy', robot: 'antenna', ghost: 'none', human: 'none', dragon: 'horn' };
const DEFAULT_TAIL = { cat: 'thin', fox: 'fluffy', squirrel: 'bushy', dog: 'stub', mouse: 'thin', dragon: 'spike', rabbit: 'puff', bear: 'puff', sheep: 'puff' };
const MUZZLE = new Set(['dog', 'bear', 'fox', 'mouse', 'sheep']);
const FACE_SPAN = 1.8;
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

/* 캐릭터 조립. 반환: { group, face, hit, anims, auraParts, top, bottom, head:{y,r}, spec } */
export function buildCharacter(specIn) {
  const s = normalizeSpec(specIn);
  if (s.image) return buildStandee(s);
  const st = s.style, px = st === 'pixel';
  const R = layout(s.body);
  const group = new THREE.Group();
  const anims = [], auraParts = [];

  // 스타일별 지오메트리 (8비트는 각지게)
  const G = {
    sphere: (r, ...a) => (px ? new THREE.SphereGeometry(r, 6, 4, ...a) : new THREE.SphereGeometry(r, 32, 20, ...a)),
    ball: px ? new THREE.BoxGeometry(1.7, 1.7, 1.7) : new THREE.SphereGeometry(1, 20, 14),
    capsule: (r, len) => (px ? new THREE.BoxGeometry(r * 2, len + r * 2, r * 2) : new THREE.CapsuleGeometry(r, len, 8, 20)),
    cone: (r, h, seg = 16) => new THREE.ConeGeometry(r, h, px ? 4 : seg),
    cyl: (rt, rb, h, seg = 24, open = false, ts, tl) => new THREE.CylinderGeometry(rt, rb, h, px ? 6 : seg, 1, open, ts, tl),
    torus: (r, t, arc) => new THREE.TorusGeometry(r, t, px ? 3 : 8, px ? 8 : 32, arc),
    lathe: (pts) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), px ? 6 : 28),
    tube: (curve, r) => new THREE.TubeGeometry(curve, px ? 5 : 20, r, px ? 4 : 8),
    box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
  };
  const M = (color, extra) => material(st, color, extra);
  // 부품 생성: 색을 받아 스타일 재질 + 외곽선
  const part = (geo, color, { outline = true, extra, k, mat } = {}) => {
    const m = new THREE.Mesh(geo, mat || M(color, extra));
    m.castShadow = true;
    if (outline) { const L = lineFor(st, color); const o = new THREE.Mesh(geo, outlineMat(L.color)); o.scale.setScalar(k ? 1 + (k - 1) * ((L.k - 1) / 0.08) : L.k); m.add(o); }
    return m;
  };
  const ball = (r, color, pos, scale = [1, 1, 1], opts) => { const m = part(G.ball, color, opts); m.scale.set(r * scale[0], r * scale[1], r * scale[2]); m.position.set(...pos); return m; };
  const gold = st === 'flat' ? M('#e9c46a') : st === 'pixel' ? M('#e9c46a') : new THREE.MeshStandardMaterial({ color: '#e9c46a', metalness: 0.6, roughness: 0.3, emissive: '#e9c46a', emissiveIntensity: 0.2 });
  const glowMat = (c) => (st === 'flat' ? M(c) : new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.8, flatShading: px }));

  const isHuman = s.species === 'human';
  const skin = isHuman ? '#ffe2cc' : s.bodyColor;
  const body = s.bodyColor, outfit = s.outfitColor, accent = s.accentColor, ink = '#2a2d3a';
  const iris = isHuman || s.species === 'robot' ? accent : shadeHex(body, -0.35);

  /* ---- 머리 (반지름 17 기준 좌표로 만들고 R.hs 로 축소) ---- */
  const head = new THREE.Group(); head.position.y = R.headY; head.scale.setScalar(R.hs); group.add(head);
  const headScale = { round: [1, 0.96, 0.96], wide: [1.18, 0.9, 1], tall: [0.92, 1.14, 0.95] }[s.head];
  const boxHead = px || s.species === 'robot';
  const headMesh = part(boxHead ? G.box(32, 29, 29) : new THREE.SphereGeometry(17, 40, 30), skin);
  headMesh.scale.set(...headScale); head.add(headMesh);
  const faceMat = new THREE.MeshBasicMaterial({ map: faceTexture(s.eyes, s.mouth, false, st, iris), transparent: true, depthWrite: false });
  let face;
  if (boxHead) {
    if (s.species === 'robot') { const screen = part(G.box(26, 20, 1), '#e6f8ff', { outline: false }); screen.position.set(0, -1, 14.3); headMesh.add(screen); }
    face = new THREE.Mesh(new THREE.PlaneGeometry(27, 27), faceMat); face.position.set(0, 0, 14.9); headMesh.add(face);
  } else {
    face = new THREE.Mesh(new THREE.SphereGeometry(17 * 1.012, 32, 24, Math.PI / 2 - FACE_SPAN / 2, FACE_SPAN, Math.PI / 2 - FACE_SPAN / 2, FACE_SPAN), faceMat);
    headMesh.add(face);
  }
  // 사람: 머리카락 (아니메는 앞머리 가닥 추가)
  if (isHuman) {
    const hair = part(G.sphere(17 * 1.06, 0, Math.PI * 2, 0, Math.PI * 0.42), body, { k: 1.04 }); hair.rotation.x = -0.25; headMesh.add(hair);
    headMesh.add(ball(17 * 1.02, body, [0, -1, -4], [1, 1, 0.9], { k: 1.04 }));
    for (const sx of [-1, 1]) headMesh.add(ball(3.2, skin, [sx * 16.5, -1, 0], [0.6, 1, 1], { outline: false }));
    if (st === 'anime' || s.body !== 'chibi') {
      for (let i = -2; i <= 2; i++) { const bang = part(G.cone(3.4, 11, 4), body, { k: 1.05 }); bang.position.set(i * 5, 11, 13.5 - Math.abs(i) * 1.5); bang.rotation.set(Math.PI - 0.35, 0, i * 0.15); headMesh.add(bang); }
      if (s.body === 'tall' || st === 'anime') { const tail = ball(6, body, [0, -10, -15], [1, 2.2, 1], { k: 1.05 }); headMesh.add(tail); }
    }
  }
  if (MUZZLE.has(s.species)) {
    const mc = lum(body) > 0.8 ? '#f4efe6' : '#ffffff';
    headMesh.add(ball(6.5, mc, [0, -5, boxHead ? 15.5 : 13.5], [1.25, 0.82, 0.85]));
    headMesh.add(ball(2.3, ink, [0, -2.5, boxHead ? 20.5 : 19.2], [1.2, 0.85, 0.8], { outline: false }));
  }
  if (s.species === 'bird' || s.mouth === 'beak') { const beak = part(G.cone(4, 9), '#ffb347'); beak.rotation.x = Math.PI / 2; beak.position.set(0, -4, boxHead ? 19 : 19); headMesh.add(beak); }
  if (s.species === 'frog') for (const sx of [-1, 1]) headMesh.add(ball(6.5, skin, [sx * 7.5, 14, 4]));
  if (s.species === 'sheep') for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; headMesh.add(ball(5.2, '#ffffff', [Math.cos(a) * 10, 14 + Math.sin(i * 1.7) * 2, Math.sin(a) * 9])); }
  if (s.species === 'dragon') for (let i = 0; i < 4; i++) { const sp = part(G.cone(2.6, 7, 6), accent); sp.position.set(0, 14 - i * 6, -14 + i * 1.5); sp.rotation.x = -0.9 - i * 0.25; headMesh.add(sp); }

  /* ---- 귀 ---- */
  const ears = s.ears === 'auto' ? DEFAULT_EARS[s.species] : s.ears;
  const pink = '#f7b8c6';
  const earGroup = new THREE.Group(); head.add(earGroup); anims.push({ kind: 'ears', m: earGroup });
  if (ears === 'cat' || ears === 'fox') {
    const h = ears === 'fox' ? 16 : 12, w = ears === 'fox' ? 6.5 : 6.2;
    for (const sx of [-1, 1]) {
      const e = part(G.cone(w, h, 4), body, { k: 1.1 }); e.position.set(sx * 9, 13 + h * 0.3, 0); e.rotation.set(0, Math.PI / 4, -sx * 0.38); earGroup.add(e);
      const inn = new THREE.Mesh(G.cone(w * 0.55, h * 0.7, 4), M(pink)); inn.position.set(sx * 9.2, 12.6 + h * 0.3, 2.2); inn.rotation.copy(e.rotation); earGroup.add(inn);
    }
  } else if (ears === 'bunny') {
    for (const sx of [-1, 1]) {
      const e = ball(4.4, body, [sx * 6.5, 25, -1], [1, 3.6, 0.72], { k: 1.1 }); e.rotation.z = -sx * 0.14; earGroup.add(e);
      const inn = ball(2.2, pink, [sx * 6.6, 25, 2], [1, 5.6, 0.4], { outline: false }); inn.rotation.z = -sx * 0.14; earGroup.add(inn);
    }
  } else if (ears === 'bear') {
    for (const sx of [-1, 1]) { earGroup.add(ball(5.4, body, [sx * 11.5, 12.5, 0], [1, 1, 0.75], { k: 1.1 })); earGroup.add(ball(2.8, pink, [sx * 11.5, 12.5, 2.8], [1, 1, 0.4], { outline: false })); }
  } else if (ears === 'mouse') {
    for (const sx of [-1, 1]) { earGroup.add(ball(8.5, body, [sx * 14, 11, -1], [1, 1, 0.42])); earGroup.add(ball(5.5, pink, [sx * 14, 11, 1.5], [1, 1, 0.3], { outline: false })); }
  } else if (ears === 'floppy') {
    for (const sx of [-1, 1]) { const e = ball(5, body, [sx * 15.5, 1, -1], [0.62, 1.9, 0.62], { k: 1.1 }); e.rotation.z = sx * 0.32; earGroup.add(e); }
  } else if (ears === 'antenna') {
    const stk = part(G.cyl(0.9, 0.9, 14, 8), ink, { outline: false }); stk.position.set(2, 22, 0); stk.rotation.z = -0.25; earGroup.add(stk);
    const tip = new THREE.Mesh(G.ball, glowMat(accent)); tip.scale.setScalar(3.6); tip.position.set(4, 29.5, 0); earGroup.add(tip);
  } else if (ears === 'horn') {
    for (const sx of [-1, 1]) { const h = part(G.cone(3.4, 12, 14), '#fff6e6'); h.position.set(sx * 8.5, 17, -1); h.rotation.z = -sx * 0.4; earGroup.add(h); }
  }

  /* ---- 몸통·팔·다리 ---- */
  const torsoLen = R.torsoLen, torsoR = R.torsoR;
  let torso;
  if (s.species === 'ghost') {
    torso = part(G.lathe([[0, R.feetY + 4], [torsoR * 0.6, R.feetY + 8], [torsoR * 0.95, R.torsoBottom], [torsoR * 1.1, R.torsoY], [torsoR, R.torsoTop - 2], [0, R.torsoTop]]), body, { extra: { transparent: true, opacity: 0.88 }, k: 1.06 });
  } else {
    torso = part(s.species === 'robot' ? G.box(torsoR * 2, torsoLen + torsoR * 2, torsoR * 1.6) : G.capsule(torsoR, torsoLen), body);
    torso.position.y = R.torsoY;
    if (s.body !== 'chibi') torso.scale.set(1, 1, 0.78); // 길쭉한 체형은 몸통을 약간 납작하게
  }
  group.add(torso);
  if (!['robot', 'ghost', 'human'].includes(s.species) && s.top !== 'robe') {
    const bc = lum(body) > 0.8 ? '#f4efe6' : shadeHex(body, 0.22);
    group.add(ball(torsoR * 0.7, bc, [0, R.torsoY - torsoLen * 0.15, torsoR * (s.body !== 'chibi' ? 0.45 : 0.56)], [1, 1.15 + torsoLen / 30, 0.55], { outline: false }));
  }
  const sleeve = ['jacket', 'hoodie', 'robe'].includes(s.top) ? outfit : body;
  const arms = [];
  for (const sx of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * R.shoulderX, R.shoulderY, 0); group.add(pivot);
    const arm = part(G.capsule(R.armR, R.armLen), sleeve, { k: 1.12 }); arm.position.y = -(R.armLen / 2 + R.armR * 0.5); pivot.add(arm);
    pivot.add(ball(R.armR * 1.08, skin, [0, -(R.armLen + R.armR * 1.6), 0], [1, 1, 1], { k: 1.12 }));
    pivot.rotation.z = sx * (s.body === 'chibi' ? 0.55 : 0.22);
    arms.push(pivot);
  }
  anims.push({ kind: 'arms', arms, base: s.body === 'chibi' ? 0.55 : 0.22 });
  const legs = [];
  if (s.species !== 'ghost' && s.top !== 'robe') {
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(sx * R.legX, R.legY + R.legLen / 2 + R.legR, 0); group.add(pivot);
      const leg = part(G.capsule(R.legR, R.legLen), s.species === 'robot' ? ink : (s.body !== 'chibi' && s.top !== 'none' ? shadeHex(outfit, -0.25) : body), { k: 1.12 });
      leg.position.y = -(R.legLen / 2 + R.legR); pivot.add(leg);
      if (s.body !== 'chibi') { const shoe = ball(R.legR * 1.25, ink, [0, -(R.legLen + R.legR * 1.8), R.legR * 0.5], [1, 0.7, 1.5], { k: 1.1 }); pivot.add(shoe); }
      legs.push(pivot);
    }
    anims.push({ kind: 'legs', legs });
  }

  /* ---- 의상 ---- */
  if (['jacket', 'hoodie', 'vest'].includes(s.top)) {
    const shell = part(G.capsule(torsoR + 0.9, torsoLen), outfit, { k: 1.06 }); shell.position.y = R.torsoY; if (s.body !== 'chibi') shell.scale.set(1, 1, 0.8); group.add(shell);
    const zip = part(G.box(torsoR * 0.45, (torsoLen + torsoR * 2) * 0.66, 2), s.top === 'vest' ? body : '#ffffff', { outline: false }); zip.position.set(0, R.torsoY + 1, (torsoR + 0.5) * (s.body !== 'chibi' ? 0.8 : 1)); group.add(zip);
    const collar = part(G.torus(torsoR * 0.75, torsoR * 0.22), outfit, { k: 1.1 }); collar.rotation.x = Math.PI / 2; collar.position.y = R.neckY - 0.5; group.add(collar);
    if (s.top === 'hoodie') { const hood = part(G.torus(10 * R.hs + 2, 3.4 * R.hs + 0.6, Math.PI * 1.3), outfit, { k: 1.08 }); hood.position.set(0, R.neckY + 5 * R.hs, -9 * R.hs); hood.rotation.set(0.3, 0, Math.PI * 1.35); group.add(hood); }
    if (s.top === 'jacket') for (const sx of [-1, 1]) { const strip = part(G.box(1.4, torsoLen + torsoR * 1.5, 1), accent, { outline: false }); strip.position.set(sx * torsoR * 0.75, R.torsoY, torsoR * (s.body !== 'chibi' ? 0.72 : 0.94)); strip.rotation.y = sx * 0.5; group.add(strip); }
  } else if (s.top === 'cape') {
    const h = (R.torsoTop - R.feetY) * (s.body === 'chibi' ? 0.95 : 0.8);
    const cape = new THREE.Mesh(G.cyl(torsoR + 1, torsoR * 1.9, h, 28, true, Math.PI / 2 + 0.25, Math.PI - 0.5), M(outfit, { side: THREE.DoubleSide }));
    cape.castShadow = true; cape.position.y = R.neckY - h / 2; group.add(cape); anims.push({ kind: 'cape', m: cape });
    const clasp = new THREE.Mesh(G.ball, gold); clasp.scale.setScalar(Math.min(2.6, torsoR * 0.26)); clasp.position.set(0, R.neckY - (s.body === 'chibi' ? 0 : torsoR * 0.6), torsoR * (s.body === 'chibi' ? 0.9 : 0.8)); group.add(clasp);
  } else if (s.top === 'robe') {
    const robe = part(G.lathe([[0, R.feetY], [torsoR * 1.5, R.feetY + 1], [torsoR * 1.25, R.torsoBottom], [torsoR * 1.1, R.torsoY], [torsoR * 0.9, R.neckY], [0, R.neckY + 1]]), outfit, { k: 1.05 });
    group.add(robe);
    const sash = part(G.torus(torsoR * 1.14, 1.8), accent, { k: 1.1 }); sash.rotation.x = Math.PI / 2; sash.position.y = R.waistY; group.add(sash);
  } else if (s.top === 'scarf') {
    const sc = part(G.torus(torsoR * 0.8, 2.8), outfit, { k: 1.1 }); sc.rotation.x = Math.PI / 2; sc.position.y = R.neckY; group.add(sc);
    const end = part(G.box(4.5, 12, 2), outfit, { k: 1.1 }); end.position.set(torsoR * 0.5, R.neckY - 6, torsoR * 0.85); end.rotation.z = 0.2; group.add(end); anims.push({ kind: 'cape', m: end });
  }

  /* ---- 꼬리 ---- */
  const tailKind = DEFAULT_TAIL[s.species] || (s.extras.includes('tail') ? 'thin' : null);
  if (tailKind) {
    const tail = new THREE.Group(); tail.position.set(0, R.hipY, -torsoR * (s.body !== 'chibi' ? 0.75 : 0.9)); group.add(tail); anims.push({ kind: 'tail', m: tail });
    if (tailKind === 'puff') tail.add(ball(4.5, '#ffffff', [0, 0, -2]));
    else if (tailKind === 'stub') tail.add(ball(3, body, [0, 3, -4], [0.8, 1.5, 0.8]));
    else if (tailKind === 'thin' || tailKind === 'spike') {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 2, -9), new THREE.Vector3(0, 10, -15), new THREE.Vector3(2, 18, -13)]);
      tail.add(part(G.tube(curve, tailKind === 'spike' ? 2.6 : 1.6), body, { k: 1.15 }));
      if (tailKind === 'spike') { const t = part(G.cone(3, 7, 6), accent); t.position.set(2, 21, -12); tail.add(t); }
    } else if (tailKind === 'fluffy') {
      const t = ball(6, body, [0, 6, -9], [0.9, 1.9, 0.9]); t.rotation.x = 0.7; tail.add(t);
      tail.add(ball(3.4, '#ffffff', [0, 13, -14], [1, 1.2, 1]));
    } else if (tailKind === 'bushy') {
      for (let i = 0; i < 6; i++) { const a = i / 5; tail.add(ball(6 + a * 2, body, [0, a * 26, -6 - Math.sin(a * Math.PI) * 10], [1, 1, 1], { k: 1.06 })); }
    }
  }

  /* ---- 모자 (머리 좌표) ---- */
  if (s.hat === 'cap') {
    const cap = part(G.sphere(17 * 1.04, 0, Math.PI * 2, 0, Math.PI * 0.42), accent, { k: 1.04 }); cap.rotation.x = -0.15; head.add(cap);
    const brim = part(G.cyl(10, 10, 1.2, 24, false, -Math.PI / 2, Math.PI), accent, { k: 1.08 }); brim.position.set(0, 8, 10); brim.rotation.x = 0.3; head.add(brim);
  } else if (s.hat === 'witch') {
    const brim = part(G.cyl(22, 22, 1.4, 32), accent, { k: 1.04 }); brim.position.y = 13; head.add(brim);
    const cone = part(G.cone(12, 32, 24), accent, { k: 1.05 }); cone.position.set(0, 29, -1); cone.rotation.z = 0.18; head.add(cone);
    const band = part(G.torus(11.6, 1.2), outfit, { outline: false }); band.rotation.x = Math.PI / 2; band.position.y = 15; head.add(band);
  } else if (s.hat === 'crown') {
    const ring = new THREE.Mesh(G.cyl(10, 10, 7, 24, true), gold); ring.position.y = 17.5; head.add(ring);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; const sp = new THREE.Mesh(G.cone(2.4, 6, 8), gold); sp.position.set(Math.cos(a) * 9.6, 23.5, Math.sin(a) * 9.6); head.add(sp); }
    head.add(ball(2.4, '#e94b3c', [0, 18, 10.2], [1, 1, 1], { outline: false }));
  } else if (s.hat === 'beanie') {
    const b = part(G.sphere(17 * 1.05, 0, Math.PI * 2, 0, Math.PI * 0.4), accent, { k: 1.04 }); b.rotation.x = -0.1; head.add(b);
    const rim = part(G.torus(15, 2.4), accent, { k: 1.08 }); rim.rotation.x = Math.PI / 2 - 0.1; rim.position.y = 8.5; head.add(rim);
    head.add(ball(4, '#ffffff', [0, 19.5, -1]));
  } else if (s.hat === 'helmet') {
    head.add(part(G.sphere(17 * 1.14, 0, Math.PI * 2, 0, Math.PI * 0.55), accent, { k: 1.04 }));
    const visor = part(G.torus(17 * 1.12, 1.6, Math.PI), '#ffffff', { outline: false }); visor.rotation.set(Math.PI / 2 - 0.25, 0, Math.PI); visor.position.y = 3; head.add(visor);
  } else if (s.hat === 'flower') {
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; head.add(ball(2.8, accent, [11 + Math.cos(a) * 3.4, 12 + Math.sin(a) * 3.4, 8], [1, 1, 0.6], { outline: false })); }
    head.add(ball(2, '#fae587', [11, 12, 9.5], [1, 1, 1], { outline: false }));
  }

  /* ---- 얼굴 소품 (머리 좌표) ---- */
  const fz = boxHead ? 15.5 : 0; // 네모 머리는 앞면이 더 앞에 있음
  if (s.faceAcc === 'goggles') {
    const strap = part(G.torus(17 * 1.02, 1.1), ink, { outline: false }); strap.rotation.x = Math.PI / 2 - 0.45; strap.position.y = 7; head.add(strap);
    for (const sx of [-1, 1]) {
      const rim = part(G.torus(4.6, 1.5), '#5b5f73'); rim.position.set(sx * 6.2, 11.5, Math.max(12.4, fz)); rim.rotation.x = -0.75; head.add(rim);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(4.2, px ? 6 : 20), glowMat(accent)); lens.position.set(sx * 6.2, 11.6, Math.max(12.7, fz + 0.3)); lens.rotation.x = -0.75; head.add(lens);
    }
  } else if (s.faceAcc === 'glasses' || s.faceAcc === 'sunglasses') {
    const z = boxHead ? fz + 0.6 : 16.6;
    for (const sx of [-1, 1]) {
      if (s.faceAcc === 'sunglasses') { const l = part(G.cyl(4.4, 4.4, 1, 20), '#1b1d26', { outline: false }); l.rotation.x = Math.PI / 2; l.position.set(sx * 6, -0.8, z); head.add(l); }
      else { const r = part(G.torus(4, 0.7), ink, { outline: false }); r.position.set(sx * 6, -0.8, z); head.add(r); }
    }
    const bridge = part(G.cyl(0.6, 0.6, 4, 6), ink, { outline: false }); bridge.rotation.z = Math.PI / 2; bridge.position.set(0, 0, z + 0.6); head.add(bridge);
  } else if (s.faceAcc === 'mask') {
    if (boxHead) { const m = part(G.box(30, 10, 2), '#2c2c3a', { outline: false }); m.position.set(0, -8, fz + 0.4); head.add(m); }
    else head.add(new THREE.Mesh(new THREE.SphereGeometry(17 * 1.03, 32, 12, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.55, Math.PI * 0.3), M('#2c2c3a', { side: THREE.DoubleSide })));
  }

  /* ---- 추가 장식 ---- */
  for (const ex of s.extras) {
    if (ex === 'headphones') {
      const band = part(G.torus(17 * 1.08, 1.4, Math.PI), accent, { k: 1.15 }); band.position.y = 1; head.add(band);
      for (const sx of [-1, 1]) { const cup = part(G.cyl(5.2, 5.2, 4, 20), accent, { k: 1.1 }); cup.rotation.z = Math.PI / 2; cup.position.set(sx * 17 * 1.08, 1, 0); head.add(cup); }
    } else if (ex === 'belt') {
      const b = new THREE.Mesh(G.torus(torsoR + 0.9, 2), gold); b.rotation.x = Math.PI / 2; b.position.y = R.waistY; if (s.body !== 'chibi') b.scale.set(1, 0.8, 1); group.add(b);
      const buckle = new THREE.Mesh(G.cyl(Math.min(4.5, torsoR * 0.55), Math.min(4.5, torsoR * 0.55), 1.6, 20), gold); buckle.rotation.x = Math.PI / 2; buckle.position.set(0, R.waistY, (torsoR + 1.4) * (s.body !== 'chibi' ? 0.8 : 1)); group.add(buckle);
      group.add(ball(1.8, '#e94b3c', [0, R.waistY, (torsoR + 2.4) * (s.body !== 'chibi' ? 0.8 : 1)], [1, 1, 1], { outline: false }));
    } else if (ex === 'wings') {
      for (const sx of [-1, 1]) {
        const w = new THREE.Group(); w.position.set(sx * torsoR * 0.5, R.chestY, -torsoR * 0.85); w.scale.x = sx; group.add(w); anims.push({ kind: 'wing', m: w, sx });
        for (let i = 0; i < 4; i++) { const f = ball(1, '#ffffff', [9 + i * 2, 4 - i * 3, 0], [9 - i, 3, 1.2], { k: 1.1 }); f.rotation.z = 0.5 - i * 0.25; w.add(f); }
      }
    } else if (ex === 'halo') {
      const h = new THREE.Mesh(G.torus(11 * Math.max(R.hs, 0.75), 1.5), glowMat('#fae587'));
      h.rotation.x = Math.PI / 2; h.position.y = R.headY + R.headR * 1.25 + 8; group.add(h); auraParts.push({ kind: 'halo', m: h, y: h.position.y });
    } else if (ex === 'star') {
      const stm = new THREE.Mesh(new THREE.OctahedronGeometry(3.4), gold); stm.scale.z = 0.45; stm.position.set(torsoR * 0.5, R.chestY, torsoR * (s.body !== 'chibi' ? 0.82 : 1.05)); group.add(stm);
    } else if (ex === 'bowtie') {
      for (const sx of [-1, 1]) { const c = part(G.cone(2.6, 5, 4), accent, { k: 1.12 }); c.rotation.z = sx * Math.PI / 2; c.position.set(sx * 2.6, R.neckY - 1.5, torsoR * 0.95); group.add(c); }
      group.add(ball(1.4, accent, [0, R.neckY - 1.5, torsoR * 1.0], [1, 1, 1], { outline: false }));
    } else if (ex === 'backpack') {
      const bp = part(G.box(torsoR * 1.5, Math.min(16, torsoLen + torsoR), 7), accent, { k: 1.06 }); bp.position.set(0, R.torsoY + 1, -torsoR - 2); group.add(bp);
    } else if (ex === 'sparkle') {
      for (let i = 0; i < 6; i++) { const c = i % 2 ? '#fae587' : '#92d9e8'; const m = new THREE.Mesh(new THREE.OctahedronGeometry(2.4), glowMat(c)); group.add(m); auraParts.push({ kind: 'sparkle', m, i }); }
    } else if (ex === 'orbit') {
      const path = new THREE.Mesh(new THREE.TorusGeometry(34, 0.4, 4, 64), new THREE.MeshBasicMaterial({ color: '#92d9e8', transparent: true, opacity: 0.6 })); path.rotation.x = Math.PI / 2 - 0.35; group.add(path);
      ['#de647a', '#2af786', '#fae587'].forEach((c, i) => { const m = new THREE.Mesh(px ? new THREE.BoxGeometry(5, 5, 5) : new THREE.SphereGeometry(3.2, 12, 8), glowMat(c)); group.add(m); auraParts.push({ kind: 'orbit', m, i }); });
    }
  }

  group.traverse((n) => { if (n.isMesh) n.receiveShadow = false; });
  const top = R.headY + R.headR * 1.2 + (['cap', 'beanie', 'flower', 'none'].includes(s.hat) ? 0 : 12 * R.hs) + (['bunny'].includes(ears) ? 18 * R.hs : ['cat', 'fox', 'antenna', 'horn'].includes(ears) ? 8 * R.hs : 0);
  const bottom = R.feetY;
  const hit = new THREE.Mesh(new THREE.CapsuleGeometry(Math.max(16, torsoR + 8), Math.max(4, top - bottom - 32), 4, 8), hitMat); hit.position.y = (top + bottom) / 2; group.add(hit);
  return { group, face, faceMat, hit, anims, auraParts, top, bottom, head: { y: R.headY, r: R.headR }, spec: s, iris };
}

/* ---------- 그림 아바타: 올린 그림을 메시로 변형해 움직이게 함 (간이 Live2D) ----------
 * rig(그림 좌표, 0~1, y는 위→아래): eyes [[x,y,r],[x,y,r]] (r = 그림 높이 대비 반지름), mouth [x,y,w,h], neck(머리/몸 경계 y)
 * - 정점 셰이더: 숨쉬기, 목을 축으로 머리 기울이기, 위쪽(머리카락·귀) 흔들림, 걸을 때 출렁임
 * - 픽셀 셰이더: 눈 영역을 위아래로 접어 깜빡임, 입 영역을 늘려 말하기
 */
const PUPPET_VS = `
uniform float uTime, uBreath, uHeadRot, uSway, uSquash, uNeck, uH, uW;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  float yb = p.y + uH * 0.5;                       // 발에서부터 높이
  p.y = -uH * 0.5 + yb * (1.0 + uSquash);          // 출렁임(늘고 줄기)
  p.x *= 1.0 - uSquash * 0.6;
  float neckY = -uH * 0.5 + uNeck * uH * (1.0 + uSquash);
  // 숨쉬기: 가슴 부분이 살짝 부풀었다 줄었다
  float chest = smoothstep(uNeck + 0.02, uNeck - 0.18, uv.y) * smoothstep(0.08, 0.3, uv.y);
  p.x *= 1.0 + uBreath * chest * 0.025;
  // 머리: 목을 축으로 기울이기 + 위아래로 까딱
  float head = smoothstep(uNeck - 0.03, uNeck + 0.07, uv.y);
  vec2 rel = vec2(p.x, p.y - neckY);
  float a = uHeadRot * head;
  rel = vec2(rel.x * cos(a) - rel.y * sin(a), rel.x * sin(a) + rel.y * cos(a));
  p.x = rel.x; p.y = rel.y + neckY + head * uBreath * uH * 0.005;
  // 맨 위(머리카락·귀·모자)는 바람에 흔들리듯
  float top = clamp((uv.y - uNeck) / max(1.0 - uNeck, 0.05), 0.0, 1.0);
  p.x += sin(uTime * 1.9 + uv.y * 5.0) * uSway * top * top * uW * 0.025;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const PUPPET_FS = `
uniform sampler2D map;
uniform float uBlink, uMouth, uAspect;
uniform vec3 uEyeL, uEyeR;
uniform vec4 uMouthBox;
varying vec2 vUv;
vec2 blinkEye(vec2 uv, vec3 e, float b) {
  vec2 d = vec2((uv.x - e.x) * uAspect, uv.y - e.y);
  float rx = e.z * 1.3, ry = e.z * 1.05;
  if (b <= 0.01 || (d.x * d.x) / (rx * rx) + (d.y * d.y) / (ry * ry) > 1.0) return uv;
  float k = max(1.0 - b, 0.06);
  float sy = d.y / k;                              // 눈 내용을 가운데 선으로 접음
  if (abs(sy) > ry * 0.9) return vec2(uv.x, e.y + ry * 1.2); // 접힌 자리는 눈 위 피부색으로
  return vec2(uv.x, e.y + sy);
}
vec2 openMouth(vec2 uv, vec4 m, float o) {
  if (o <= 0.01) return uv;
  float hh = m.w * 0.5 * (1.0 + o * 1.6);
  if (abs(uv.x - m.x) > m.z * 0.6 || abs(uv.y - m.y) > hh) return uv;
  return vec2(uv.x, m.y + (uv.y - m.y) / (1.0 + o * 1.6)); // 입을 위아래로 늘림
}
void main() {
  vec2 uv = vUv;
  uv = blinkEye(uv, uEyeL, uBlink);
  uv = blinkEye(uv, uEyeR, uBlink);
  uv = openMouth(uv, uMouthBox, uMouth);
  vec4 c = texture2D(map, uv);
  if (c.a < 0.35) discard;
  gl_FragColor = c;
  #include <colorspace_fragment>
}`;

const texCache = new Map();
function standeeTexture(url) {
  if (texCache.has(url)) return texCache.get(url);
  const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  texCache.set(url, t); return t;
}
function buildStandee(s) {
  const group = new THREE.Group();
  const H = s.body === 'tall' ? 96 : s.body === 'normal' ? 86 : 78;
  const aspect = s.image.w / s.image.h;
  const W = Math.min(H * aspect, 110);
  const Hh = W / aspect;
  const map = standeeTexture(s.image.url);
  const rig = s.image.rig || DEFAULT_RIG;
  const toUv = (x, y) => [x, 1 - y];
  const [lx, ly] = toUv(rig.eyes[0][0], rig.eyes[0][1]), [rx, ry] = toUv(rig.eyes[1][0], rig.eyes[1][1]);
  const [mx, my] = toUv(rig.mouth[0], rig.mouth[1]);
  const uniforms = {
    map: { value: map },
    uTime: { value: 0 }, uBreath: { value: 0 }, uHeadRot: { value: 0 }, uSway: { value: 0.6 }, uSquash: { value: 0 },
    uNeck: { value: 1 - rig.neck }, uH: { value: Hh }, uW: { value: W }, uAspect: { value: aspect },
    uBlink: { value: 0 }, uMouth: { value: 0 },
    uEyeL: { value: new THREE.Vector3(lx, ly, rig.eyes[0][2]) }, uEyeR: { value: new THREE.Vector3(rx, ry, rig.eyes[1][2]) },
    uMouthBox: { value: new THREE.Vector4(mx, my, rig.mouth[2], rig.mouth[3]) },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: PUPPET_VS, fragmentShader: PUPPET_FS, side: THREE.DoubleSide });
  const card = new THREE.Mesh(new THREE.PlaneGeometry(W, Hh, 18, 28), mat);
  card.castShadow = true;
  card.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.35 });
  const flip = new THREE.Group(); flip.add(card); group.add(flip);
  const top = Hh / 2, bottom = -Hh / 2;
  const hit = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, Hh * 0.95, 14), hitMat); group.add(hit);
  const headY = top - Hh * Math.max(0.12, rig.eyes[0][1]);
  return {
    group, face: null, faceMat: null, hit, anims: [{ kind: 'puppet', m: card, flip, u: uniforms, blink: 0 }], auraParts: [],
    top, bottom, head: { y: headY, r: Math.max(8, Hh * rig.neck * 0.5) }, spec: s, iris: null, standee: true,
  };
}

// 매 프레임 애니메이션 (팔·다리 흔들기·꼬리·망토·날개·오라)
const axisX = new THREE.Vector3(1, 0, 0);
export function animateCharacter(ch, t, speed = 0, st = {}) {
  const sp = Math.min(1, speed / 260);
  for (const a of ch.anims) {
    if (a.kind === 'arms') a.arms.forEach((p, i) => { const sx = i ? 1 : -1; p.rotation.z = sx * (a.base - sp * a.base * 0.5) + Math.sin(t / 260 + i * Math.PI) * 0.06; p.rotation.x = Math.sin(t / 300 + i * Math.PI) * (0.1 + sp * 0.5); });
    else if (a.kind === 'legs') a.legs.forEach((p, i) => { p.rotation.x = Math.sin(t / 300 + i * Math.PI) * (0.06 + sp * 0.35); });
    else if (a.kind === 'tail') a.m.rotation.y = Math.sin(t / 240) * 0.35;
    else if (a.kind === 'cape') a.m.rotation.x = -0.1 - sp * 0.45 + Math.sin(t / 380) * 0.05;
    else if (a.kind === 'wing') a.m.rotation.y = a.sx * (0.3 + Math.sin(t / 160) * 0.35);
    else if (a.kind === 'ears') a.m.rotation.z = Math.sin(t / 900) * 0.03;
    else if (a.kind === 'puppet') {
      const u = a.u;
      u.uTime.value = t / 1000;
      u.uBreath.value = Math.sin(t / 650);
      u.uHeadRot.value = Math.sin(t / 1400) * 0.045 + Math.sin(t / 530) * 0.012 * sp;
      u.uSway.value = 0.5 + sp * 1.4;
      u.uSquash.value = Math.sin(t / 700) * 0.008 - Math.abs(Math.sin(t / 150)) * 0.035 * sp; // 걸을 때 통통
      a.blink += ((st.blink ? 1 : 0) - a.blink) * 0.6;
      u.uBlink.value = a.blink;
      u.uMouth.value = st.talk ? 0.5 + 0.5 * Math.sin(t / 55) * Math.sin(t / 170) : 0;
    }
  }
  for (const p of ch.auraParts) {
    if (p.kind === 'halo') p.m.position.y = p.y + Math.sin(t / 400) * 2;
    else if (p.kind === 'sparkle') { const an = t / 1200 + p.i * 1.047; p.m.position.set(Math.cos(an) * 34, Math.sin(t / 300 + p.i) * 12, Math.sin(an) * 34); p.m.rotation.y = t / 300; }
    else if (p.kind === 'orbit') { const an = t / 700 + p.i * 2.09; p.m.position.set(Math.cos(an) * 34, 0, Math.sin(an) * 34).applyAxisAngle(axisX, -0.35); }
  }
}

// 지오메트리 정리 (재질은 캐시·공유하므로 그대로 둠)
export function disposeCharacter(ch) {
  ch.group.traverse((n) => { if (n.geometry) n.geometry.dispose(); });
}
