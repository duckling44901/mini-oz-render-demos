/* =========================================================
 * MINI OZ 이미지 아바타 도구
 * - 올린 그림의 단색 배경을 지우고(테두리에서 번지는 플러드 필), 캐릭터만 잘라
 *   흰 스티커 테두리를 둘러 2D 스탠디 아바타용 PNG를 만든다.
 * - AI가 그림을 볼 수 있게 작은 JPEG 썸네일도 만든다.
 * ========================================================= */

const MAX_INPUT = 900;   // 처리할 때 긴 변 최대 픽셀
const MAX_OUTPUT_H = 512; // 저장할 스탠디 높이

export async function loadImageFile(file) {
  if (!file || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('PNG, JPG, WEBP 이미지만 쓸 수 있어요');
  if (file.size > 8 * 1024 * 1024) throw new Error('8MB 이하 이미지만 쓸 수 있어요');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.decoding = 'async'; img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

function toCanvas(img, maxSide) {
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * k));
  c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * k));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// 테두리 픽셀 중 가장 흔한 색 = 배경색 (8단계로 양자화해서 셈)
function borderColor(d, w, h) {
  const counts = new Map(); let alphaEdge = 0, total = 0;
  const add = (i) => {
    total++; if (d[i + 3] < 200) { alphaEdge++; return; }
    const key = ((d[i] >> 5) << 6) | ((d[i + 1] >> 5) << 3) | (d[i + 2] >> 5);
    const e = counts.get(key) || { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += d[i]; e.g += d[i + 1]; e.b += d[i + 2]; counts.set(key, e);
  };
  for (let x = 0; x < w; x++) { add((x) * 4); add(((h - 1) * w + x) * 4); }
  for (let y = 0; y < h; y++) { add((y * w) * 4); add((y * w + w - 1) * 4); }
  let best = null; for (const e of counts.values()) if (!best || e.n > best.n) best = e;
  return { alreadyTransparent: alphaEdge / total > 0.5, color: best ? [best.r / best.n, best.g / best.n, best.b / best.n] : [255, 255, 255], share: best ? best.n / total : 0 };
}

// 단색 배경 제거: 테두리에서 시작해 배경색과 비슷한 픽셀만 지움 (캐릭터 안쪽의 같은 색은 남음)
function removeBackground(c, tolerance) {
  const ctx = c.getContext('2d'); const { width: w, height: h } = c;
  const im = ctx.getImageData(0, 0, w, h); const d = im.data;
  const bg = borderColor(d, w, h);
  if (bg.alreadyTransparent) return { removed: false, reason: 'already' };
  if (bg.share < 0.35) return { removed: false, reason: 'busy' }; // 배경이 복잡하면 건드리지 않음
  const [br, bgc, bb] = bg.color;
  const dist = (i) => Math.hypot(d[i] - br, d[i + 1] - bgc, d[i + 2] - bb);
  const seen = new Uint8Array(w * h); const stack = [];
  const push = (p) => { if (!seen[p]) { seen[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  const soft = tolerance * 1.6;
  while (stack.length) {
    const p = stack.pop(); const i = p * 4; const dd = dist(i);
    if (dd > soft) continue;
    // 가장자리는 부드럽게 (안티앨리어싱 잔여물 정리)
    d[i + 3] = dd <= tolerance ? 0 : Math.min(d[i + 3], Math.round(255 * (dd - tolerance) / (soft - tolerance)));
    if (dd > tolerance) continue;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) push(p - 1); if (x < w - 1) push(p + 1); if (y > 0) push(p - w); if (y < h - 1) push(p + w);
  }
  ctx.putImageData(im, 0, 0);
  return { removed: true };
}

function alphaBounds(c) {
  const { width: w, height: h } = c; const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * 스탠디 PNG 만들기
 * @returns {Promise<{blob: Blob, dataUrl: string, w: number, h: number, removed: boolean, note: string}>}
 */
export async function makeStandee(img, { removeBg = true, tolerance = 34, outline = true } = {}) {
  const src = toCanvas(img, MAX_INPUT);
  let r = { removed: false, reason: 'off' };
  if (removeBg) r = removeBackground(src, tolerance);
  const b = alphaBounds(src) || { x: 0, y: 0, w: src.width, h: src.height };
  const pad = outline ? 10 : 2;
  const k = Math.min(1, MAX_OUTPUT_H / (b.h + pad * 2));
  const out = document.createElement('canvas');
  out.width = Math.round((b.w + pad * 2) * k); out.height = Math.round((b.h + pad * 2) * k);
  const ctx = out.getContext('2d');
  const crop = document.createElement('canvas'); crop.width = out.width; crop.height = out.height;
  crop.getContext('2d').drawImage(src, b.x, b.y, b.w, b.h, pad * k, pad * k, b.w * k, b.h * k);
  const hasAlpha = r.removed || r.reason === 'already';
  if (outline && hasAlpha) {
    // 흰 실루엣을 여러 방향으로 찍어 스티커 테두리
    const sil = document.createElement('canvas'); sil.width = out.width; sil.height = out.height;
    const sc = sil.getContext('2d'); sc.drawImage(crop, 0, 0); sc.globalCompositeOperation = 'source-in'; sc.fillStyle = '#ffffff'; sc.fillRect(0, 0, sil.width, sil.height);
    const rad = Math.max(3, Math.round(6 * k * 1.4));
    for (let a = 0; a < 24; a++) ctx.drawImage(sil, Math.cos((a / 24) * Math.PI * 2) * rad, Math.sin((a / 24) * Math.PI * 2) * rad);
  }
  ctx.drawImage(crop, 0, 0);
  const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
  const note = r.removed ? '배경을 지웠어요' : r.reason === 'already' ? '투명 배경 그림이에요' : r.reason === 'busy' ? '배경이 복잡해서 지우지 않았어요 (단색 배경이나 투명 PNG가 가장 잘 나와요)' : '배경을 그대로 뒀어요';
  return { blob, dataUrl: out.toDataURL('image/png'), w: out.width, h: out.height, removed: hasAlpha, note };
}

// AI에 보낼 작은 JPEG (base64, data: 접두어 없음)
export function thumbnailBase64(img, maxSide = 384) {
  const c = toCanvas(img, maxSide);
  const flat = document.createElement('canvas'); flat.width = c.width; flat.height = c.height;
  const g = flat.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(c, 0, 0);
  return flat.toDataURL('image/jpeg', 0.85).split(',')[1];
}

// 키 없이 쓰는 대체: 그림에서 많이 쓰인 색 3개 뽑기 (배경색 제외)
export function dominantColors(img, n = 3) {
  const c = toCanvas(img, 96); const { width: w, height: h } = c; const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const bg = borderColor(d, w, h);
  const bins = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    if (!bg.alreadyTransparent && Math.hypot(r - bg.color[0], g - bg.color[1], b - bg.color[2]) < 40) continue;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const e = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += r; e.g += g; e.b += b; bins.set(key, e);
  }
  const hex = (v) => Math.round(v).toString(16).padStart(2, '0');
  return [...bins.values()].sort((a, b) => b.n - a.n).slice(0, n).map((e) => `#${hex(e.r / e.n)}${hex(e.g / e.n)}${hex(e.b / e.n)}`);
}
