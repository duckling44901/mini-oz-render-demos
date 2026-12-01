/* =========================================================
 * 움직임 맞추기: 그림에서 눈·입·목 위치를 자동으로 찾고, 사용자가 끌어서 고치는 편집기
 * 좌표는 모두 그림 기준 0~1 (x 왼→오, y 위→아래). 눈 반지름 r 은 그림 높이 대비.
 * ========================================================= */
import { DEFAULT_RIG, normalizeRig } from './avatar.js';

export async function loadImg(src) {
  const im = new Image();
  if (/^https?:/.test(src)) im.crossOrigin = 'anonymous'; // Storage 그림도 픽셀을 읽을 수 있게
  im.src = src; await im.decode(); return im;
}

/* ---------- 자동 감지: 위쪽 절반에서 나란히 있는 어두운 덩어리 두 개 = 눈 ---------- */
export function autoRig(img) {
  const W = 140, H = Math.max(1, Math.round((img.height / img.width) * W));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  // 캐릭터 영역(불투명)의 세로 범위
  let top = H, bot = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 128) { if (y < top) top = y; if (y > bot) bot = y; }
  if (bot <= top) return { ...DEFAULT_RIG, found: false };
  const bodyH = bot - top;
  const yMax = top + bodyH * 0.55;
  const dark = new Uint8Array(W * H);
  for (let y = top; y < yMax; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4; if (d[i + 3] < 200) continue;
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (l < 85) dark[y * W + x] = 1;
  }
  // 연결된 덩어리 찾기
  const seen = new Uint8Array(W * H), blobs = [];
  for (let p = 0; p < W * H; p++) {
    if (!dark[p] || seen[p]) continue;
    const st = [p]; seen[p] = 1; let n = 0, sx = 0, sy = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    while (st.length) {
      const q = st.pop(); const x = q % W, y = (q / W) | 0; n++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const nq of [q - 1, q + 1, q - W, q + W]) if (nq >= 0 && nq < W * H && dark[nq] && !seen[nq] && Math.abs((nq % W) - x) <= 1) { seen[nq] = 1; st.push(nq); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (n >= 3 && n <= W * H * 0.01 && bw / bh < 3 && bh / bw < 3.5) blobs.push({ x: sx / n, y: sy / n, n, bw, bh });
  }
  // 높이가 비슷하고 적당히 떨어진 쌍 중 가장 그럴듯한 것
  let best = null;
  for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) {
    const a = blobs[i], b = blobs[j];
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    if (dx < W * 0.06 || dx > W * 0.5 || dy > Math.max(3, dx * 0.25)) continue;
    const sizeSim = Math.min(a.n, b.n) / Math.max(a.n, b.n);
    const score = sizeSim * 2 - dy / dx - Math.abs((a.x + b.x) / 2 - W / 2) / W + Math.min(a.n, b.n) / 40;
    if (!best || score > best.score) best = { a, b, score };
  }
  if (!best) return { ...DEFAULT_RIG, neck: (top + bodyH * 0.4) / H, found: false };
  const [L, R] = best.a.x < best.b.x ? [best.a, best.b] : [best.b, best.a];
  const sep = R.x - L.x, ey = (L.y + R.y) / 2;
  const r = (b) => Math.max(1.5, Math.max(b.bw, b.bh) * 0.75) / H;
  return Object.assign(normalizeRig({
    eyes: [[L.x / W, L.y / H, r(L)], [R.x / W, R.y / H, r(R)]],
    mouth: [(L.x + R.x) / 2 / W, (ey + sep * 0.62) / H, (sep * 0.38) / W, Math.max(2, sep * 0.16) / H],
    neck: Math.min((bot - 2) / H, (ey + sep * 1.55) / H), // 턱 아래쯤
  }), { found: true });
}

/* ---------- 편집기 ---------- */
export function createRigEditor(canvas, onChange) {
  const ctx = canvas.getContext('2d');
  let img = null, rig = normalizeRig(DEFAULT_RIG), box = { x: 0, y: 0, w: 1, h: 1 }, drag = null;
  const DPR = Math.min(2, devicePixelRatio || 1);
  function fit() {
    const cw = canvas.clientWidth || 260, ch = canvas.clientHeight || 300;
    canvas.width = cw * DPR; canvas.height = ch * DPR;
    if (!img) return;
    const k = Math.min(cw / img.width, ch / img.height) * 0.94;
    box = { w: img.width * k, h: img.height * k }; box.x = (cw - box.w) / 2; box.y = (ch - box.h) / 2;
  }
  const P = (x, y) => [box.x + x * box.w, box.y + y * box.h];
  const U = (px, py) => [(px - box.x) / box.w, (py - box.y) / box.h];
  function draw() {
    const cw = canvas.width / DPR, ch = canvas.height / DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, cw, ch);
    // 투명 배경 체크무늬
    for (let y = 0; y < ch; y += 12) for (let x = 0; x < cw; x += 12) { ctx.fillStyle = ((x + y) / 12) % 2 ? '#eef3f7' : '#ffffff'; ctx.fillRect(x, y, 12, 12); }
    if (!img) return;
    ctx.drawImage(img, box.x, box.y, box.w, box.h);
    // 목선
    const [, ny] = P(0, rig.neck);
    ctx.setLineDash([6, 5]); ctx.strokeStyle = '#4fb8cf'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(box.x - 4, ny); ctx.lineTo(box.x + box.w + 4, ny); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#4fb8cf'; ctx.font = '700 11px Pretendard, sans-serif'; ctx.fillText('목 (위는 머리)', box.x + 4, ny - 5);
    // 눈
    rig.eyes.forEach((e, i) => {
      const [x, y] = P(e[0], e[1]); const r = e[2] * box.h;
      ctx.strokeStyle = '#3b6fd8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y, r * 1.3, r * 1.05, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#3b6fd8'; ctx.beginPath(); ctx.arc(x + r * 1.3, y, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(i ? '눈R' : '눈L', x - 10, y - r * 1.05 - 4);
    });
    // 입
    const [mx, my] = P(rig.mouth[0], rig.mouth[1]); const mw = rig.mouth[2] * box.w, mh = rig.mouth[3] * box.h;
    ctx.strokeStyle = '#de647a'; ctx.lineWidth = 2; ctx.strokeRect(mx - mw / 2, my - mh / 2, mw, mh);
    ctx.fillStyle = '#de647a'; ctx.beginPath(); ctx.arc(mx + mw / 2, my + mh / 2, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillText('입', mx - 5, my + mh / 2 + 13);
  }
  function hit(px, py) {
    for (let i = 0; i < 2; i++) {
      const e = rig.eyes[i]; const [x, y] = P(e[0], e[1]); const r = e[2] * box.h;
      if (Math.hypot(px - (x + r * 1.3), py - y) < 8) return { kind: 'eyeR', i };
    }
    const [mx, my] = P(rig.mouth[0], rig.mouth[1]); const mw = rig.mouth[2] * box.w, mh = rig.mouth[3] * box.h;
    if (Math.hypot(px - (mx + mw / 2), py - (my + mh / 2)) < 8) return { kind: 'mouthR' };
    for (let i = 0; i < 2; i++) {
      const e = rig.eyes[i]; const [x, y] = P(e[0], e[1]);
      if (Math.hypot(px - x, py - y) < Math.max(10, e[2] * box.h * 1.3)) return { kind: 'eye', i };
    }
    if (Math.abs(px - mx) < Math.max(10, mw / 2) && Math.abs(py - my) < Math.max(8, mh / 2)) return { kind: 'mouth' };
    const [, ny] = P(0, rig.neck); if (Math.abs(py - ny) < 9) return { kind: 'neck' };
    return null;
  }
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    if (!img) return; const [px, py] = pos(e); drag = hit(px, py);
    if (drag) { try { canvas.setPointerCapture(e.pointerId); } catch { /* 무시 */ } e.preventDefault(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!img) return; const [px, py] = pos(e);
    if (!drag) { canvas.style.cursor = hit(px, py) ? 'grab' : 'default'; return; }
    const [u, v] = U(px, py); const c = (n) => Math.min(1, Math.max(0, n));
    if (drag.kind === 'eye') { rig.eyes[drag.i][0] = c(u); rig.eyes[drag.i][1] = c(v); }
    else if (drag.kind === 'eyeR') { const e = rig.eyes[drag.i]; e[2] = Math.max(0.006, Math.abs(u - e[0]) * box.w / box.h / 1.3); }
    else if (drag.kind === 'mouth') { rig.mouth[0] = c(u); rig.mouth[1] = c(v); }
    else if (drag.kind === 'mouthR') { rig.mouth[2] = Math.max(0.015, Math.abs(u - rig.mouth[0]) * 2); rig.mouth[3] = Math.max(0.008, Math.abs(v - rig.mouth[1]) * 2); }
    else if (drag.kind === 'neck') rig.neck = Math.min(0.9, Math.max(0.1, v));
    draw();
  });
  const end = () => { if (drag) { drag = null; onChange?.(normalizeRig(rig)); } };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  addEventListener('resize', () => { fit(); draw(); });
  return {
    async set(src, r) { img = src ? await loadImg(src) : null; rig = JSON.parse(JSON.stringify(normalizeRig(r) || DEFAULT_RIG)); fit(); draw(); },
    get rig() { return normalizeRig(rig); },
    redraw() { fit(); draw(); },
  };
}
