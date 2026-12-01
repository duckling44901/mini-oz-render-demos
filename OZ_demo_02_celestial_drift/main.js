/* =========================================================
 * MINI OZ — 3D 데모 (Three.js)
 * - 순백 광장 + 중앙 코어 타워 + 회전 궤도 링 + 3D 아바타
 * - 실시간 동기화: BroadcastChannel (같은 브라우저의 탭끼리)
 *   → 나중에 Supabase Realtime 채널로 net.send / onNet 만 교체하면 됨
 * 좌표계: 아바타 a.x / a.y = 바닥 평면의 (x, z). 높이는 Three.js의 y.
 * ========================================================= */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { loadImageFile, makeStandee } from './imagekit.js';
import { autoRig, createRigEditor, loadImg } from './rigeditor.js';
import { SPECIES, OPTIONS, COLORS, MAX_EXTRAS, normalizeSpec, legacyToSpec, randomSpec, buildCharacter, animateCharacter, faceTexture, disposeCharacter, setImageOrigin } from './avatar.js';

const $ = (s) => document.querySelector(s);
const now = () => performance.now();
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lerpAngle = (a, b, k) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };

if (CONFIG.SUPABASE_URL) setImageOrigin(`${CONFIG.SUPABASE_URL}/storage/v1/object/public/avatars/`);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
};

/* ---------- 디자인 상수 (기획서 2.1) ---------- */
const P = { cyan: '#92d9e8', cyanDeep: '#4fb8cf', coral: '#de647a', mint: '#2af786', yellow: '#fae587', ink: '#33415c', silver: '#c9d3df' };
const WORLD_R = 1400;
const SPEED = 270;
const AV_R = 22;
const FLOAT_H = 44;
const TOWER = { collide: 135 };
const RING = { r: 330, h: 150, speed: 0.07 };
const CHAT_COOLDOWN = 1500;
const WAVE_COOLDOWN = 2000;
const GHOST_TIMEOUT = 30000;

const RING_OBJECTS = [
  { id: 'guestbook', kind: 'orb', label: '방명록', color: P.yellow },
  { id: 'lms', kind: 'card', label: '숭실대 LMS', short: 'LMS', color: P.cyan, url: 'https://canvas.ssu.ac.kr', desc: '강의 자료, 과제, 공지를 확인하는 숭실대 학습관리시스템.' },
  { id: 'teleport', kind: 'portal', label: '텔레포트 링', color: P.cyan },
  { id: 'path', kind: 'card', label: 'SSU-PATH', short: 'PATH', color: P.mint, url: 'https://path.ssu.ac.kr', desc: '비교과 프로그램 신청과 이력 관리.' },
  { id: 'library', kind: 'card', label: '숭실대 도서관', short: 'LIB', color: P.coral, url: 'https://oasis.ssu.ac.kr', desc: '자료 검색, 열람실 좌석, 대출 현황.' },
];
RING_OBJECTS.forEach((o, i) => { o.angle = (i / RING_OBJECTS.length) * Math.PI * 2 + 0.9; });

const ANNOUNCEMENTS = [
  { title: '미니 OZ 3D 데모 오픈', body: '순백의 광장에 오신 걸 환영해요. 타워, 회전 링, 방명록을 둘러보세요.' },
  { title: '멀티플레이 미리보기', body: '같은 브라우저에서 탭을 하나 더 열면, 두 아바타가 실시간으로 서로 보여요.' },
  { title: '성과 발표회 QR 입장', body: '설정 → QR 코드에서 현재 주소의 QR을 띄울 수 있어요.' },
];


/* ---------- 상태 ---------- */
const keys = { up: false, down: false, left: false, right: false, rise: false, fall: false };
const joy = { x: 0, y: 0 };
const cam = { x: 0, y: 0, alt: 170, yaw: 0, pitch: 0.38, dist: 1250 };
let W = innerWidth, H = innerHeight;

let entered = false;
let me = null;
const myId = (() => { try { let v = sessionStorage.getItem('minioz.id'); if (!v) { v = uid(); sessionStorage.setItem('minioz.id', v); } return v; } catch { return uid(); } })();
const remotes = new Map();
const bots = [];
let moveTarget = null;
let pendingObj = null;
let lastChatAt = -Infinity, lastWaveAt = -Infinity;
let settings = Object.assign({ sound: false, npc: true }, store.get('minioz.settings', {}));
const whisperThreads = new Map();
let whisperWith = null;
let popupFor = null;
let profile = store.get('minioz.profile', null);

/* ---------- 사운드 ---------- */
const sfx = {
  ac: null,
  play(freq = 660, dur = 0.14, type = 'sine') {
    if (!settings.sound) return;
    try {
      this.ac = this.ac || new (window.AudioContext || window.webkitAudioContext)();
      const t = this.ac.currentTime;
      const o = this.ac.createOscillator(), g = this.ac.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(freq * 1.5, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.ac.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch { /* 오디오 불가 */ }
  },
};

/* =========================================================
 * Three.js 씬
 * ========================================================= */
const canvas = $('#world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const SKY = new THREE.Color('#26304a');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 900, 3500);

const camera = new THREE.PerspectiveCamera(48, W / H, 4, 9000);

scene.add(new THREE.HemisphereLight(0xcbd8ff, 0x33304f, 1.45));
scene.add(new THREE.AmbientLight(0x9daaff, 0.42));
const sun = new THREE.DirectionalLight(0xc5d7ff, 1.55);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -700, right: 700, top: 700, bottom: -700, near: 10, far: 2600 });
sun.shadow.bias = -0.0005;
sun.shadow.radius = 6;
scene.add(sun, sun.target);

const col = (c) => new THREE.Color(c);

/* ---------- 하늘 돔: 위는 순백, 수평선은 하늘빛, 수면 아래는 라벤더 ---------- */
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(6000, 48, 32),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: col('#29365f') }, mid: { value: col('#34476f') }, bottom: { value: col('#645477') } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP;
      void main(){ float y = vP.y; vec3 c = y > 0.0 ? mix(mid, top, smoothstep(0.0, 0.45, y)) : mix(mid, bottom, smoothstep(0.0, 0.5, -y));
      gl_FragColor = vec4(c, 1.0); }`,
  }),
);
scene.add(skyDome);

/* ---------- Ethereal sunlight shafts: soft layered cones in the canopy ---------- */
const sunbeams = new THREE.Group();
sunbeams.name = 'Ethereal sunlight shafts';
scene.add(sunbeams);
const beamColors = ['#91bbff', '#c3a8ff', '#a7e4ff', '#e3c8ff', '#91d8e8'];
for (let i = 0; i < 9; i++) {
  const height = 1760;
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { beamColor: { value: new THREE.Color(beamColors[i % beamColors.length]) }, strength: { value: 0.18 + (i % 3) * 0.035 } },
    vertexShader: 'varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 beamColor; uniform float strength; varying vec3 vLocal;
      void main(){ float along = clamp((vLocal.y + 880.0) / 1760.0, 0.0, 1.0);
      float radius = mix(205.0, 52.0, along); float radial = length(vLocal.xz) / radius;
      float core = exp(-radial * radial * 5.0); float edge = 1.0 - smoothstep(0.35, 1.0, radial);
      float ends = smoothstep(0.0, 0.16, along) * (1.0 - smoothstep(0.76, 1.0, along));
      float alpha = strength * (core * 0.44 + edge * 0.16) * ends;
      gl_FragColor = vec4(beamColor, alpha); }`,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(52, 205, height, 24, 1, true), beamMat);
  const angle = i * 2.399;
  const radius = 250 + (i % 3) * 165;
  beam.position.set(Math.cos(angle) * radius, 790, Math.sin(angle) * radius);
  beam.rotation.z = Math.sin(angle) * 0.11;
  beam.rotation.x = Math.cos(angle) * 0.11;
  sunbeams.add(beam);
}

/* ---------- 수면: 위아래로 통과할 수 있는 반투명 유리막 ---------- */
const SURFACE_R = WORLD_R + 600;
const surface = new THREE.Mesh(new THREE.CircleGeometry(SURFACE_R, 128), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }));
surface.rotation.x = -Math.PI / 2; surface.renderOrder = 1; scene.add(surface);
const shadowFloor = new THREE.Mesh(new THREE.CircleGeometry(SURFACE_R, 96), new THREE.ShadowMaterial({ opacity: 0.08, side: THREE.DoubleSide }));
shadowFloor.rotation.x = -Math.PI / 2; shadowFloor.position.y = 0.3; shadowFloor.receiveShadow = true; scene.add(shadowFloor);

// 수면 위 동심원 그리드 + 방사선
function circleLine(r, color, opacity, y = 0.6, dashed = false) {
  const pts = []; for (let i = 0; i <= 128; i++) { const a = (i / 128) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  const m = dashed ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 8, gapSize: 18 }) : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const l = new THREE.Line(g, m); if (dashed) l.computeLineDistances(); return l;
}
for (let r = 200; r <= WORLD_R; r += 150) scene.add(circleLine(r, P.cyan, 0.55 * (1 - r / (WORLD_R * 1.2))));
scene.add(circleLine(WORLD_R + 30, P.cyan, 0.6, 0.6, true));
{
  const pts = [];
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * 200, 0.5, Math.sin(a) * 200), new THREE.Vector3(Math.cos(a) * WORLD_R, 0.5, Math.sin(a) * WORLD_R)); }
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: P.cyan, transparent: true, opacity: 0.15 })));
}
// 수면 위로 퍼지는 동심원
const waterRing = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 128), new THREE.MeshBasicMaterial({ color: P.cyan, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
waterRing.rotation.x = -Math.PI / 2; waterRing.position.y = 0.8; scene.add(waterRing);
// 월드 경계: 은은한 구형 격자 (이 안에서 자유롭게 비행)
const boundary = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.MeshBasicMaterial({ color: P.cyan, wireframe: true, transparent: true, opacity: 0.05, depthWrite: false }));
boundary.scale.set(WORLD_R + 40, 980, WORLD_R + 40); scene.add(boundary);

// 부유 입자
const PARTICLE_N = 900;
const particleBase = [];
const particleGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(PARTICLE_N * 3), cols = new Float32Array(PARTICLE_N * 3);
  const palette = ['#dceaff', '#b4caff', '#eadbff', '#9ce9ff', '#f2e4ff', P.silver].map(col);
  for (let i = 0; i < PARTICLE_N; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * WORLD_R * 1.15;
    const b = { x: Math.cos(a) * r, y: rand(-620, 900), z: Math.sin(a) * r, ph: Math.random() * 10, sp: rand(0.3, 0.8) };
    particleBase.push(b);
    const c = pick(palette); cols.set([c.r, c.g, c.b], i * 3);
  }
  particleGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  particleGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}
const dotTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const particles = new THREE.Points(particleGeo, new THREE.PointsMaterial({ size: 13, map: dotTex, vertexColors: true, transparent: true, opacity: 0.84, depthWrite: false, blending: THREE.AdditiveBlending }));
scene.add(particles);
function updateParticles(t) {
  const arr = particleGeo.attributes.position.array;
  for (let i = 0; i < PARTICLE_N; i++) {
    const b = particleBase[i];
    arr[i * 3] = b.x + Math.cos(t / 1800 * b.sp + b.ph) * 12;
    arr[i * 3 + 1] = b.y + Math.sin(t / 1400 * b.sp + b.ph) * 18;
    arr[i * 3 + 2] = b.z + Math.sin(t / 2100 * b.sp + b.ph) * 12;
  }
  particleGeo.attributes.position.needsUpdate = true;
}

/* ---------- 중앙 코어 타워 (첨탑형 · 수면 위아래로 이어짐) ---------- */
const pickables = [];
function pickable(mesh, data) { mesh.userData.pick = data; pickables.push(mesh); return mesh; }

const PASTEL = ['#f7a8c4', '#fae587', '#a8ecd9', '#92d9e8', '#c9b8f2', '#ffc8a2', '#ffffff'];
const tower = new THREE.Group(); scene.add(tower);
const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.05, emissive: "#ffffff", emissiveIntensity: 0.28 });
const goldMat = new THREE.MeshStandardMaterial({ color: '#e9c46a', roughness: 0.28, metalness: 0.65, emissive: '#e9c46a', emissiveIntensity: 0.18 });
const pinkMat = new THREE.MeshStandardMaterial({ color: '#f6b3c8', roughness: 0.3, emissive: '#f6b3c8', emissiveIntensity: 0.12 });
const mintMat = new THREE.MeshStandardMaterial({ color: '#a8ecd9', roughness: 0.25, emissive: '#a8ecd9', emissiveIntensity: 0.15, transparent: true, opacity: 0.9 });
const lavMat = new THREE.MeshStandardMaterial({ color: '#c9b8f2', roughness: 0.3, emissive: '#c9b8f2', emissiveIntensity: 0.15 });
const silverEdge = new THREE.LineBasicMaterial({ color: P.cyan, transparent: true, opacity: 0.8 });

function lathe(profile, mat, parent = tower) {
  const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 64);
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
function band(r, y, t = 1.6, mat = goldMat, parent = tower) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 72), mat); m.rotation.x = Math.PI / 2; m.position.y = y; parent.add(m); return m;
}
function jewelRing(r, y, n, size, colors) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = colors[i % colors.length];
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.2 }));
    m.position.set(Math.cos(a) * r, y, Math.sin(a) * r); tower.add(m);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(size * 1.25, size * 0.25, 6, 20), goldMat);
    rim.position.copy(m.position); rim.lookAt(0, y, 0); tower.add(rim);
  }
}

// 상부: 넓은 돔 기단 → 잘록한 목 → 층층이 쌓인 받침
const SPHERE_Y = 270;
const upper = lathe([
  [0, 0], [118, 0], [121, 5], [116, 16], [100, 30], [76, 41], [46, 49], [30, 57], [27, 70], [35, 84], [37, 96],
  [27, 110], [20, 128], [22, 148], [31, 164], [33, 178], [25, 190], [18, 199], [0, 199],
], whiteMat);
pickable(upper, { type: 'tower' });
band(120, 5, 2.2); band(77, 41); band(37.5, 90, 1.4); band(32, 170, 1.4);
jewelRing(104, 26, 10, 5.5, [P.coral, '#c9b8f2', P.mint, P.yellow]);
jewelRing(34, 128, 6, 3.6, [P.coral, P.cyan]);

// 머리: 반투명 유리 구체 + 코랄 코어
const towerShell = new THREE.Mesh(new THREE.SphereGeometry(72, 64, 48), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.4, clearcoat: 1, clearcoatRoughness: 0.08, depthWrite: false }));
towerShell.position.y = SPHERE_Y; towerShell.castShadow = true; tower.add(pickable(towerShell, { type: 'tower' }));
const shellRim = new THREE.Mesh(new THREE.SphereGeometry(72.5, 40, 24), new THREE.MeshBasicMaterial({ color: '#c9b8f2', wireframe: true, transparent: true, opacity: 0.07 }));
shellRim.position.y = SPHERE_Y; tower.add(shellRim);
band(73, SPHERE_Y, 1.8);
const core = new THREE.Mesh(new THREE.SphereGeometry(24, 40, 30), new THREE.MeshStandardMaterial({ color: P.coral, emissive: P.coral, emissiveIntensity: 0.9, roughness: 0.3 }));
core.position.y = SPHERE_Y; tower.add(core);
const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: P.coral, transparent: true, opacity: 0.55, depthWrite: false }));
coreGlow.scale.set(130, 130, 1); coreGlow.position.y = SPHERE_Y; tower.add(coreGlow);
const corePulse = new THREE.Mesh(new THREE.TorusGeometry(34, 1.2, 8, 64), new THREE.MeshBasicMaterial({ color: P.coral, transparent: true, opacity: 0.5 }));
corePulse.position.y = SPHERE_Y; tower.add(corePulse);

// 첨탑: 구슬 스택 + 뾰족한 끝
lathe([[0, 0], [20, 4], [24, 12], [14, 22], [9, 30], [12, 38], [0, 44]].map(([r, h]) => [r, h]), whiteMat).position.y = SPHERE_Y + 66;
const topGem = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), pinkMat); topGem.position.y = SPHERE_Y + 120; tower.add(topGem);
band(11, SPHERE_Y + 120, 1.2);
const spire = new THREE.Mesh(new THREE.ConeGeometry(6, 58, 24), whiteMat); spire.position.y = SPHERE_Y + 158; spire.castShadow = true; tower.add(spire);
const halo = new THREE.Mesh(new THREE.TorusGeometry(30, 1.8, 10, 64), new THREE.MeshStandardMaterial({ color: P.cyan, emissive: P.cyan, emissiveIntensity: 0.7 }));
halo.rotation.x = Math.PI / 2; halo.position.y = SPHERE_Y + 200; tower.add(halo);

// 수면 아래로 이어지는 줄기 (유리 수면을 통해 보임)
const under = new THREE.Group(); tower.add(under);
lathe([
  [0, -250], [9, -250], [11, -228], [24, -214], [27, -200], [14, -188], [10, -150], [12, -128], [28, -112], [30, -100],
  [16, -86], [12, -50], [18, -30], [40, -12], [60, -2], [0, -2],
], whiteMat, under);
const bulbTop = lathe([[9, -300], [34, -292], [46, -276], [40, -262], [20, -254], [9, -250]], pinkMat, under);
const bulbBot = lathe([[0, -352], [30, -346], [50, -326], [48, -306], [34, -300], [9, -300]], mintMat, under);
band(30, -100, 1.3, goldMat, under); band(27, -200, 1.3, goldMat, under); band(46, -300, 1.6, goldMat, under);
// 줄기 양옆 받침대
for (const y of [-150, -60]) {
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(78, 78, 2, 48), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, roughness: 0.2 }));
  plate.position.y = y; under.add(plate);
  for (const s of [-1, 1]) {
    const pill = new THREE.Mesh(new THREE.CapsuleGeometry(4, 22, 6, 12), s > 0 ? goldMat : lavMat);
    pill.rotation.z = Math.PI / 2; pill.position.set(s * 70, y + 4, 0); under.add(pill);
  }
}

// 깃털 날개
const wings = [];
{
  const featherGeo = new THREE.SphereGeometry(1, 20, 10);
  const featherMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, emissive: '#f4f1ff', emissiveIntensity: 0.32 });
  const covertMat = new THREE.MeshStandardMaterial({ color: '#f3f0fb', roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.25 });
  const feather = (len, ang, z, mat, parent, w = 7) => {
    const pv = new THREE.Group(); pv.rotation.z = ang; pv.position.z = z;
    const m = new THREE.Mesh(featherGeo, mat); m.scale.set(len, w, 2); m.position.x = len * 0.95; m.castShadow = true;
    pv.add(m); parent.add(pv); return pv;
  };
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(side * 58, SPHERE_Y - 4, -6); pivot.scale.x = side;
    for (let i = 0; i < 11; i++) feather(118 - i * 7.5, 0.62 - i * 0.085, -i * 0.4, featherMat, pivot, 7.5 - i * 0.25);
    for (let i = 0; i < 7; i++) feather(62 - i * 4, 0.5 - i * 0.09, 4, covertMat, pivot, 8);
    for (let i = 0; i < 5; i++) feather(30, 0.42 - i * 0.12, 7, featherMat, pivot, 7);
    tower.add(pivot); wings.push({ pivot, side });
  }
}

// 수면 위 파스텔 타일 링 (층마다 반대로 회전)
const tileRings = [];
function tileRing({ r, y, n, d = 14, h = 3.5, speed, parent = scene, tilt = 0 }) {
  const g = new THREE.Group(); g.position.y = y; g.rotation.x = tilt; parent.add(g);
  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.35, emissive: '#ffffff', emissiveIntensity: 0.08 }), n);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const w = (Math.PI * 2 * r) / n * 0.78;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pos.set(Math.cos(a) * r, 0, Math.sin(a) * r); q.setFromAxisAngle(up, -a + Math.PI / 2); s.set(w, h, d);
    m4.compose(pos, q, s); inst.setMatrixAt(i, m4);
    inst.setColorAt(i, col(PASTEL[(i * 3 + Math.floor(i / 7)) % PASTEL.length]));
  }
  inst.castShadow = true; inst.receiveShadow = true; g.add(inst);
  tileRings.push({ g, speed }); return g;
}
tileRing({ r: 150, y: 18, n: 64, speed: 0.06 });
tileRing({ r: 198, y: 10, n: 84, speed: -0.035 });
tileRing({ r: 250, y: 4, n: 108, d: 12, speed: 0.022 });
tileRing({ r: 108, y: SPHERE_Y - 46, n: 48, d: 10, h: 3, speed: -0.09 });
tileRing({ r: 96, y: SPHERE_Y + 30, n: 40, d: 8, h: 2.5, speed: 0.12, tilt: 0.25 });

// 타워 뒤편 소용돌이 장식 (카메라를 향해 펼쳐지는 원판)
const burst = new THREE.Group(); burst.position.y = SPHERE_Y; scene.add(burst);
const burstSpin = new THREE.Group(); burst.add(burstSpin);
{
  const ribbonMats = [P.cyan, '#a8ecd9', '#bfe9f2'].map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
  for (let i = 0; i < 14; i++) {
    const base = (i / 14) * Math.PI * 2 + rand(-0.1, 0.1);
    const len = rand(120, 190), r0 = rand(140, 175), dir = i % 2 ? 1 : -1;
    const pts = [];
    for (let k = 0; k <= 24; k++) {
      const s = k / 24;
      let rr = r0 + len * s, a = base + dir * 0.35 * s;
      if (s > 0.72) { const c = (s - 0.72) / 0.28; rr -= 46 * c * c; a += dir * 1.6 * c * c; } // 끝이 말려 올라가는 갈고리
      pts.push(new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, -40 + Math.sin(s * 3 + i) * 10));
    }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, rand(3.5, 6), 8, false);
    burstSpin.add(new THREE.Mesh(geo, ribbonMats[i % 3]));
  }
  // 점선 동심원
  for (const [r, n, c] of [[112, 60, P.cyan], [134, 80, '#c9b8f2'], [158, 46, P.yellow]]) {
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pos.set([Math.cos(a) * r, Math.sin(a) * r, -30], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    burstSpin.add(new THREE.Points(g, new THREE.PointsMaterial({ color: c, size: 7, map: dotTex, transparent: true, depthWrite: false })));
  }
}
// 떠다니는 보석·금빛 아치 오브제
const trinkets = [];
for (let i = 0; i < 22; i++) {
  const a = rand(0, Math.PI * 2), r = rand(150, 290);
  let m;
  const k = i % 4;
  if (k === 0) m = new THREE.Mesh(new THREE.OctahedronGeometry(rand(7, 11)), new THREE.MeshStandardMaterial({ color: '#7fdc9a', emissive: '#7fdc9a', emissiveIntensity: 0.35, roughness: 0.1, metalness: 0.3, flatShading: true }));
  else if (k === 1) m = new THREE.Mesh(new THREE.TorusGeometry(rand(9, 14), 1.8, 8, 24, Math.PI), goldMat);
  else if (k === 2) m = new THREE.Mesh(new THREE.SphereGeometry(rand(4, 7), 16, 12), new THREE.MeshStandardMaterial({ color: pick([P.coral, '#c9b8f2', P.yellow]), emissive: '#ffffff', emissiveIntensity: 0.1, roughness: 0.15 }));
  else m = new THREE.Mesh(new THREE.TetrahedronGeometry(rand(6, 9)), new THREE.MeshStandardMaterial({ color: '#bfe9f2', emissive: P.cyan, emissiveIntensity: 0.3, flatShading: true }));
  m.position.set(Math.cos(a) * r, Math.sin(a) * r, rand(-20, 30));
  burstSpin.add(m); trinkets.push({ m, ph: rand(0, 10), base: m.position.clone() });
}

/* ---------- 회전 궤도 링 ---------- */
const ringGroup = new THREE.Group(); ringGroup.position.y = RING.h; scene.add(ringGroup);
{
  const band = new THREE.Mesh(new THREE.TorusGeometry(RING.r, 5, 16, 200), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, transparent: true, opacity: 0.9 }));
  band.rotation.x = Math.PI / 2; band.castShadow = true; ringGroup.add(band);
  for (const dr of [-10, 10]) {
    const edge = new THREE.Mesh(new THREE.TorusGeometry(RING.r + dr, 0.8, 6, 200), new THREE.MeshBasicMaterial({ color: P.cyan, transparent: true, opacity: 0.85 }));
    edge.rotation.x = Math.PI / 2; ringGroup.add(edge);
  }
}
// 링 위를 흐르는 빛 구슬
const ringBeads = [];
for (let i = 0; i < 36; i++) {
  const b = new THREE.Mesh(new THREE.SphereGeometry(1.8, 8, 6), new THREE.MeshBasicMaterial({ color: P.cyanDeep }));
  ringGroup.add(b); ringBeads.push({ m: b, a: (i / 36) * Math.PI * 2 });
}

function makeCardTexture(o) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 168; const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.96)'; g.beginPath(); g.roundRect(4, 4, 248, 160, 26); g.fill();
  g.lineWidth = 7; g.strokeStyle = o.color; g.stroke();
  g.fillStyle = o.color; g.beginPath(); g.roundRect(4, 4, 248, 30, [26, 26, 0, 0]); g.fill();
  g.fillStyle = P.ink; g.font = '800 54px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(o.short, 128, 102);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
for (const o of RING_OBJECTS) {
  const g = new THREE.Group(); scene.add(g); o.obj = g;
  if (o.kind === 'orb') {
    const m = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 24), new THREE.MeshStandardMaterial({ color: o.color, emissive: o.color, emissiveIntensity: 0.55, roughness: 0.25 }));
    m.castShadow = true; g.add(pickable(m, { type: 'obj', o }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: o.color, transparent: true, opacity: 0.7, depthWrite: false })); glow.scale.set(90, 90, 1); g.add(glow);
    o.spin = m;
  } else if (o.kind === 'card') {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(64, 42), new THREE.MeshBasicMaterial({ map: makeCardTexture(o), transparent: true, side: THREE.DoubleSide }));
    m.castShadow = true; g.add(pickable(m, { type: 'obj', o })); o.billboard = m;
  } else if (o.kind === 'portal') {
    const outer = new THREE.Mesh(new THREE.TorusGeometry(20, 3.5, 12, 48), new THREE.MeshStandardMaterial({ color: P.cyan, emissive: P.cyan, emissiveIntensity: 0.7 }));
    const inner = new THREE.Mesh(new THREE.TorusGeometry(12, 1.6, 8, 40), new THREE.MeshStandardMaterial({ color: P.cyanDeep, emissive: P.cyanDeep, emissiveIntensity: 0.5 }));
    outer.castShadow = true; g.add(pickable(outer, { type: 'obj', o }), inner);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(17, 32), new THREE.MeshBasicMaterial({ color: P.cyan, transparent: true, opacity: 0.25, side: THREE.DoubleSide }));
    g.add(pickable(disc, { type: 'obj', o }));
    o.spin = outer; o.spin2 = inner; o.billboardGroup = true;
  }
  // 링에서 이어지는 빛줄기
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 26, 6), new THREE.MeshBasicMaterial({ color: P.cyan, transparent: true, opacity: 0.6 }));
  beam.position.y = -24; g.add(beam);
}

function ringPos(o, t) {
  const th = o.angle + (t / 1000) * RING.speed;
  return { x: Math.cos(th) * RING.r, y: Math.sin(th) * RING.r, h: RING.h + 36 + Math.sin(t / 600 + o.angle * 3) * 6 };
}
// 링 오브젝트 바로 바깥쪽 공중 지점
function approachPoint(p) {
  const d = Math.hypot(p.x, p.y) || 1, r = d + 62;
  return { x: (p.x / d) * r, y: (p.y / d) * r, h: p.h - 6 };
}

/* ---------- 공중섬 (높이가 서로 다른 목적지) ---------- */
const ISLANDS = [
  { id: 'garden', label: '하늘 정원', x: -160, y: -860, h: 430, r: 150, color: '#a8ecd9', deco: 'garden' },
  { id: 'deck', label: '구름 전망대', x: 920, y: 60, h: 240, r: 110, color: '#92d9e8', deco: 'spire' },
  { id: 'plaza', label: '물결 광장', x: -900, y: 200, h: -30, r: 170, color: '#fae587', deco: 'fountain' },
  { id: 'lounge', label: '수면 아래 라운지', x: 260, y: 860, h: -320, r: 135, color: '#c9b8f2', deco: 'lantern' },
];
const islandLabels = [];
const camBlockers = []; // 카메라가 뚫고 들어가지 않도록 막는 메시
for (const isl of ISLANDS) {
  const g = new THREE.Group(); g.position.set(isl.x, isl.h, isl.y); scene.add(g); isl.obj = g;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(isl.r, isl.r * 0.94, 10, 64), whiteMat);
  top.castShadow = true; top.receiveShadow = true; g.add(pickable(top, { type: 'surface', isl })); camBlockers.push(top);
  const tint = new THREE.MeshStandardMaterial({ color: isl.color, roughness: 0.35, emissive: isl.color, emissiveIntensity: 0.18 });
  const bottom = lathe([[0, -150], [isl.r * 0.18, -128], [isl.r * 0.45, -86], [isl.r * 0.78, -38], [isl.r * 0.94, -5]], tint, g);
  bottom.material = tint; camBlockers.push(bottom);
  band(isl.r + 1, 5, 1.8, goldMat, g); band(isl.r * 0.62, -60, 1.3, goldMat, g);
  tileRing({ r: isl.r + 16, y: 3, n: Math.round(isl.r / 2.2), d: 10, h: 3, speed: 0.05 * (isl.h > 0 ? 1 : -1), parent: g });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: isl.color, transparent: true, opacity: 0.6, depthWrite: false }));
  glow.scale.set(90, 90, 1); glow.position.y = -150; g.add(glow);
  // 섬별 장식
  if (isl.deco === 'garden') {
    for (let i = 0; i < 9; i++) {
      const a = rand(0, Math.PI * 2), rr = rand(30, isl.r - 30), s = rand(10, 22);
      const m = new THREE.Mesh(new THREE.SphereGeometry(s, 20, 14), new THREE.MeshStandardMaterial({ color: pick(['#a8ecd9', '#7fdc9a', '#f6b3c8', '#fae587']), roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.1 }));
      m.position.set(Math.cos(a) * rr, 5 + s * 0.7, Math.sin(a) * rr); m.scale.y = 0.8; m.castShadow = true; g.add(m);
    }
    const arch = new THREE.Mesh(new THREE.TorusGeometry(36, 3, 10, 40, Math.PI), goldMat); arch.position.set(0, 5, -isl.r * 0.55); arch.castShadow = true; g.add(arch);
  } else if (isl.deco === 'spire') {
    lathe([[0, 0], [26, 0], [14, 20], [10, 90], [18, 104], [6, 118], [0, 150]], whiteMat, g).position.y = 5;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(10), new THREE.MeshStandardMaterial({ color: P.cyan, emissive: P.cyan, emissiveIntensity: 0.6, flatShading: true }));
    gem.position.y = 175; g.add(gem); isl.spin = gem;
  } else if (isl.deco === 'fountain') {
    for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.TorusGeometry(24 + i * 26, 2.4, 8, 56), new THREE.MeshStandardMaterial({ color: PASTEL[i + 1], emissive: PASTEL[i + 1], emissiveIntensity: 0.3 })); m.rotation.x = Math.PI / 2; m.position.y = 8 + i * 3; g.add(m); }
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(3, 8, 70, 16, 1, true), new THREE.MeshBasicMaterial({ color: P.cyan, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })); jet.position.y = 40; g.add(jet);
  } else if (isl.deco === 'lantern') {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, rr = isl.r * 0.7;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 40, 8), goldMat); post.position.set(Math.cos(a) * rr, 25, Math.sin(a) * rr); g.add(post);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(7, 16, 12), new THREE.MeshStandardMaterial({ color: P.yellow, emissive: P.yellow, emissiveIntensity: 0.9 })); lamp.position.set(Math.cos(a) * rr, 50, Math.sin(a) * rr); g.add(lamp);
    }
  }
  const lab = document.createElement('div'); lab.className = 'obj-name island'; lab.textContent = isl.label; islandLabels.push(lab);
}
const ISLAND_TOP = 5; // 섬 윗면 높이 (섬 기준)

// 섬 통과 방지: 윗면 위로 올리거나 아래로 밀어냄
function collideIslands(a) {
  for (const isl of ISLANDS) {
    const d = Math.hypot(a.x - isl.x, a.y - isl.y);
    if (d > isl.r + AV_R * 0.6) continue;
    const top = isl.h + ISLAND_TOP + (a.feet ?? AV_R) + 2;
    const k = 1 - d / (isl.r + 1); const bot = isl.h - 10 - 140 * Math.max(0, k) - AV_R;
    if (a.h < top && a.h > bot) { if (a.h > (top + bot) / 2 || a.h > isl.h - 30) { a.h = top; if (a.vh < 0) a.vh = 0; } else { a.h = bot; if (a.vh > 0) a.vh = 0; } }
  }
}
// 타워 통과 방지 (높이마다 반지름이 다른 원기둥으로 근사)
function towerRadiusAt(h) {
  if (h < -380 || h > 470) return 0;
  if (h < -10) return 90;
  if (h < 70) return 140;
  if (h < 185) return 58;
  if (h < 350) return 100;
  return 34;
}

/* ---------- 파동(Ripple): 보낸 아바타의 높이에서 퍼짐 ---------- */
const ripples = [];
const rippleGeo = new THREE.RingGeometry(0.93, 1, 96);
function addRipple(x, y, color = P.cyan, size = 160, dur = 1400, h = 1.2) {
  const rings = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, h, y); m.scale.setScalar(0.001); scene.add(m); return m;
  });
  ripples.push({ rings, size, dur, t0: now() });
}
function updateRipples(t) {
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i]; const k = (t - r.t0) / r.dur;
    if (k >= 1) { r.rings.forEach((m) => { scene.remove(m); m.material.dispose(); }); ripples.splice(i, 1); continue; }
    r.rings.forEach((m, j) => {
      const kk = k - j * 0.12;
      if (kk <= 0) { m.material.opacity = 0; return; }
      m.scale.setScalar(Math.max(0.001, kk * r.size)); m.material.opacity = (1 - kk) * 0.85;
    });
  }
}

// 이동 목표 표시 (공중의 빛 구슬) & 선택 표시
const targetMarker = new THREE.Group();
{
  const ring = new THREE.Mesh(new THREE.TorusGeometry(12, 1.4, 8, 40), new THREE.MeshBasicMaterial({ color: P.cyanDeep, transparent: true, opacity: 0.85 }));
  const dot = new THREE.Mesh(new THREE.SphereGeometry(3.5, 12, 8), new THREE.MeshBasicMaterial({ color: P.cyanDeep }));
  targetMarker.add(ring, dot); targetMarker.userData.ring = ring;
}
targetMarker.visible = false; scene.add(targetMarker);
// 내 아바타 아래로 떨어지는 고도 가이드선
const altLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), new THREE.LineDashedMaterial({ color: P.cyanDeep, transparent: true, opacity: 0.45, dashSize: 6, gapSize: 6 }));
altLine.computeLineDistances(); altLine.visible = false; scene.add(altLine);
const altDot = new THREE.Mesh(new THREE.RingGeometry(10, 13, 32), new THREE.MeshBasicMaterial({ color: P.cyanDeep, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
altDot.rotation.x = -Math.PI / 2; altDot.position.y = 1.5; altDot.visible = false; scene.add(altDot);
const selectMarker = new THREE.Mesh(new THREE.TorusGeometry(34, 1.3, 8, 48), new THREE.MeshBasicMaterial({ color: P.cyan, transparent: true, opacity: 0.9 }));
selectMarker.visible = false; scene.add(selectMarker);

/* =========================================================
 * 아바타 (3D) — 스펙 기반 툰 캐릭터는 avatar.js 에서 조립
 * ========================================================= */
const trailGeo = new THREE.SphereGeometry(AV_R * 0.8, 16, 12);
const glowColor = (c) => (c === '#ffffff' || c === '#f4efe6' ? P.cyan : c);

function buildAvatarObject(a) {
  const root = new THREE.Group();      // 바닥 위치
  const lift = new THREE.Group();      // 부유 높이
  const lean = new THREE.Group();      // 가속 기울기
  const yaw = new THREE.Group();       // 바라보는 방향
  root.add(lift); lift.add(lean); lean.add(yaw);
  const ch = buildCharacter(a.avatar);
  yaw.add(ch.group);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: glowColor(a.color), transparent: true, opacity: 0.3, depthWrite: false }));
  glow.scale.set(100, 100, 1); lift.add(glow);
  const trail = Array.from({ length: 7 }, () => {
    const m = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ color: glowColor(a.color), transparent: true, opacity: 0, depthWrite: false }));
    scene.add(m); return m;
  });
  ch.hit.userData.pick = { type: 'avatar', a };
  return { root, lift, lean, yaw, ch, body: ch.hit, face: ch.face, trail, glow };
}

function attachAvatar(a) {
  if (a.o3) detachAvatar(a);
  a.o3 = buildAvatarObject(a);
  a.feet = -a.o3.ch.bottom; // 섬 위에 설 때 발이 윗면에 닿도록
  a.o3.root.position.set(a.rx, 0, a.ry);
  scene.add(a.o3.root);
}
function detachAvatar(a) {
  if (!a.o3) return;
  // 재질·지오메트리는 avatar.js 에서 캐시·공유하므로 dispose 하지 않고 씬에서만 뺀다
  scene.remove(a.o3.root); a.o3.trail.forEach((m) => scene.remove(m));
  disposeCharacter(a.o3.ch);
  a.o3 = null;
}

// 좌표: x, y(=바닥 평면 z), alt(고도). rx/ry/ralt 는 화면에 그리는 위치(원격 아바타는 보간), h 는 부유 흔들림 포함 높이
// 프로필 = { nickname, status, avatar: 스펙 } — 예전 형식(color/ear/face/aura)도 자동 변환
function specOf(p) { return p.avatar ? normalizeSpec(p.avatar) : legacyToSpec(p); }
function makeAvatar(p, kind = 'remote') {
  const t = now();
  const alt = p.alt ?? FLOAT_H;
  const avatar = specOf(p);
  return {
    id: p.id, kind,
    nickname: p.nickname, status: p.status || '', avatar, color: avatar.bodyColor,
    x: p.x ?? 0, y: p.y ?? 0, alt, rx: p.x ?? 0, ry: p.y ?? 0, ralt: alt, h: alt,
    vx: 0, vy: 0, vh: 0, lean: { x: 0, z: 0 }, yaw: 0,
    bubble: null, bubbleUntil: 0, trail: [], lastTrail: 0,
    blinkNext: t + rand(1500, 4500), blinkUntil: 0, spawnAt: t, lastSeen: t, phase: Math.random() * 10, o3: null,
  };
}
function pickProfile(p) { const avatar = specOf(p); return { nickname: String(p.nickname || '').slice(0, 12), status: String(p.status || '').slice(0, 30), avatar, color: avatar.bodyColor }; }
function profileOf(a) { return { id: a.id, nickname: a.nickname, status: a.status, avatar: a.avatar, x: Math.round(a.x), y: Math.round(a.y), alt: Math.round(a.alt) }; }

const ALT_MIN = -620, ALT_MAX = 900;
function collide(a) {
  // 타워: 높이별 원기둥
  const tr = towerRadiusAt(a.alt);
  if (tr) { const d = Math.hypot(a.x, a.y); const need = tr + AV_R; if (d < need) { const k = need / (d || 1); a.x = (a.x || 0.1) * k; a.y *= k; } }
  // 공중섬
  a.h = a.alt; collideIslands(Object.assign(a, { h: a.alt })); a.alt = a.h;
  // 월드 경계 (수평 원 + 고도 범위)
  const d = Math.hypot(a.x, a.y);
  if (d > WORLD_R) { a.x *= WORLD_R / d; a.y *= WORLD_R / d; }
  a.alt = clamp(a.alt, ALT_MIN, ALT_MAX);
}
function desiredTo(a, tx, ty, speed = SPEED, th = null) {
  const dh = th === null ? 0 : th - a.alt;
  const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy, dh);
  if (d < 3) return [0, 0, d, 0];
  const s = Math.min(speed, d * 2.6); // 도착 감속 (Ease-out)
  return [(dx / d) * s, (dy / d) * s, d, (dh / d) * s];
}
// 이동 방향 + 가속도에 따라 몸체 기울기 (가속이 클수록 더 기울어짐)
function updateLean(a, ax, ay, dt) {
  let lx = a.vx / 650 + ax / 2400, lz = a.vy / 650 + ay / 2400;
  const m = Math.hypot(lx, lz); if (m > 0.5) { lx *= 0.5 / m; lz *= 0.5 / m; }
  const k = Math.min(1, dt * 8);
  a.lean.x += (lx - a.lean.x) * k; a.lean.z += (lz - a.lean.z) * k;
}
function updateYaw(a, dt) {
  const sp = Math.hypot(a.vx, a.vy);
  const target = sp > 40 ? Math.atan2(a.vx, a.vy) : cam.yaw;
  a.yaw = lerpAngle(a.yaw, target, Math.min(1, dt * (sp > 40 ? 6 : 1.5)));
}
function physics(a, dvx, dvy, dt, dvh = 0) {
  const pvx = a.vx, pvy = a.vy;
  const k = Math.min(1, dt * 4.2); // 출발 가속 (Ease-in)
  a.vx += (dvx - a.vx) * k; a.vy += (dvy - a.vy) * k; a.vh += (dvh - a.vh) * k;
  a.x += a.vx * dt; a.y += a.vy * dt; a.alt += a.vh * dt;
  collide(a);
  a.rx = a.x; a.ry = a.y; a.ralt = a.alt;
  updateLean(a, (a.vx - pvx) / Math.max(dt, 0.001), (a.vy - pvy) / Math.max(dt, 0.001), dt);
  updateYaw(a, dt);
}
function updateTrail(a, t) {
  if (Math.hypot(a.vx, a.vy, a.vh) > 60 && t - a.lastTrail > 45) { a.trail.push({ x: a.rx, y: a.ry, h: a.h, t }); a.lastTrail = t; }
  while (a.trail.length && (t - a.trail[0].t > 420 || a.trail.length > 7)) a.trail.shift();
}
function updateBlink(a, t) { if (t > a.blinkNext) { a.blinkUntil = t + 130; a.blinkNext = t + rand(2200, 5200); } }
function say(a, text) { a.bubble = text; a.bubbleUntil = now() + 6000; a.talkUntil = now() + Math.min(3000, 500 + String(text).length * 110); }

function syncAvatar3D(a, t) {
  if (!a.o3) attachAvatar(a);
  const o = a.o3;
  const bob = Math.sin(t / 520 + a.phase) * 5;
  a.h = a.ralt + bob;
  const spawnK = clamp((t - a.spawnAt) / 600, 0, 1);
  const sc = 0.2 + 0.8 * (1 - Math.pow(1 - spawnK, 3));
  o.root.position.set(a.rx, 0, a.ry);
  o.lift.position.y = a.h; o.lift.scale.setScalar(sc);
  // 오르내릴 때는 앞뒤로도 살짝 기울어짐
  o.lean.rotation.set(a.lean.z, 0, -a.lean.x);
  o.yaw.rotation.x = clamp(-a.vh / 900, -0.3, 0.3);
  if (o.ch.standee) {
    // 2D 스탠디: 항상 카메라를 보고, 화면 기준 왼쪽으로 움직이면 좌우 반전
    o.yaw.rotation.y = cam.yaw;
    const side = a.vx * Math.cos(cam.yaw) - a.vy * Math.sin(cam.yaw);
    if (Math.abs(side) > 25) a.facing = side < 0 ? -1 : 1;
    const flip = o.ch.anims[0].flip; flip.scale.x += ((a.facing || 1) - flip.scale.x) * 0.25;
  } else {
    o.yaw.rotation.y = a.yaw;
    const blink = t < a.blinkUntil;
    const tex = faceTexture(a.avatar.eyes, a.avatar.mouth, blink, a.avatar.style, o.ch.iris);
    if (o.face.material.map !== tex) o.face.material.map = tex;
  }
  o.glow.material.opacity = 0.18 + 0.08 * Math.sin(t / 700 + a.phase);
  animateCharacter(o.ch, t + a.phase * 1000, Math.hypot(a.vx, a.vy), { blink: t < a.blinkUntil, talk: t < (a.talkUntil || 0) });
  o.trail.forEach((m, i) => {
    const p = a.trail[i];
    if (!p) { m.visible = false; return; }
    const k = 1 - (t - p.t) / 420; m.visible = k > 0;
    m.position.set(p.x, p.h, p.y); m.scale.setScalar(0.5 + 0.5 * k); m.material.opacity = Math.max(0, k) * 0.22;
  });
}

/* ---------- 이름표·말풍선 (HTML 오버레이) ---------- */
const labelLayer = $('#labels');
const labelEls = new Map();
const tmpV = new THREE.Vector3();
const occRay = new THREE.Raycaster(), occDir = new THREE.Vector3(), occP = new THREE.Vector3();
// 라벨 위치가 섬에 가려져 있으면 숨김
function occluded(x, h, z) {
  occP.set(x, h, z); occDir.subVectors(occP, camera.position); const d = occDir.length();
  if (d > 3200) return true;
  occRay.set(camera.position, occDir.normalize()); occRay.far = d - 15;
  return occRay.intersectObjects(camBlockers, false).length > 0;
}
function project(x, h, z, checkOcclusion = false) {
  tmpV.set(x, h, z).project(camera);
  const onScreen = tmpV.z < 1 && tmpV.z > -1 && Math.abs(tmpV.x) < 1.2 && Math.abs(tmpV.y) < 1.2;
  return { x: (tmpV.x + 1) / 2 * W, y: (1 - tmpV.y) / 2 * H, visible: onScreen && !(checkOcclusion && occluded(x, h, z)) };
}
function getLabel(a) {
  let el = labelEls.get(a.id);
  if (!el) {
    el = { name: document.createElement('div'), bubble: document.createElement('div'), lastName: '', lastBubble: null };
    el.name.className = 'av-name'; el.bubble.className = 'av-bubble';
    labelLayer.append(el.name, el.bubble); labelEls.set(a.id, el);
  }
  return el;
}
function updateLabels(list, t) {
  const seen = new Set();
  for (const a of list) {
    seen.add(a.id);
    const el = getLabel(a);
    const label = a.nickname + (a.kind === 'bot' ? ' · NPC' : a.kind === 'guide' ? ' · 안내원' : '');
    if (label !== el.lastName) { el.name.textContent = label; el.lastName = label; }
    el.name.classList.toggle('me', a === me);
    const below = project(a.rx, a.h + (a.o3 ? a.o3.ch.bottom - 4 : -AV_R - 12), a.ry, true);
    const s = clamp(900 / cam.dist, 0.7, 1.15);
    el.name.style.display = below.visible ? '' : 'none';
    el.name.style.transform = `translate(${below.x}px, ${below.y}px) translate(-50%, 0) scale(${s})`;
    const showBubble = a.bubble && t < a.bubbleUntil;
    if (showBubble) {
      if (el.lastBubble !== a.bubble) { el.bubble.textContent = a.bubble; el.lastBubble = a.bubble; }
      const above = project(a.rx, a.h + (a.o3 ? a.o3.ch.top + 8 : AV_R + 22), a.ry, true);
      el.bubble.style.display = above.visible ? '' : 'none';
      el.bubble.style.opacity = clamp((a.bubbleUntil - t) / 400, 0, 1);
      el.bubble.style.transform = `translate(${above.x}px, ${above.y}px) translate(-50%, -100%) scale(${s})`;
    } else { el.bubble.style.display = 'none'; if (a.bubble && t >= a.bubbleUntil) a.bubble = null; }
  }
  for (const [id, el] of labelEls) if (!seen.has(id)) { el.name.remove(); el.bubble.remove(); labelEls.delete(id); }
}
// 링 오브젝트 라벨
const objLabels = RING_OBJECTS.map((o) => { const d = document.createElement('div'); d.className = 'obj-name'; d.textContent = o.label; labelLayer.appendChild(d); return d; });
islandLabels.forEach((l) => labelLayer.appendChild(l));

/* ---------- 레이더 ---------- */
const radar = $('#radar'); const rctx = radar.getContext('2d');
function drawRadar() {
  const S = radar.width, c = S / 2, R = c - 6;
  rctx.setTransform(1, 0, 0, 1, 0, 0); rctx.clearRect(0, 0, S, S);
  rctx.fillStyle = 'rgba(255,255,255,0.5)'; rctx.beginPath(); rctx.arc(c, c, R, 0, Math.PI * 2); rctx.fill();
  rctx.strokeStyle = 'rgba(146,217,232,0.7)'; rctx.lineWidth = 2;
  for (const k of [1, 0.66, 0.33]) { rctx.beginPath(); rctx.arc(c, c, R * k, 0, Math.PI * 2); rctx.stroke(); }
  const sweep = (now() / 2000) % (Math.PI * 2);
  rctx.strokeStyle = 'rgba(79,184,207,0.35)'; rctx.lineWidth = 3; rctx.beginPath(); rctx.moveTo(c, c); rctx.lineTo(c + Math.cos(sweep) * R, c + Math.sin(sweep) * R); rctx.stroke();
  // 카메라 방향 기준으로 회전 (화면 위쪽 = 카메라가 보는 방향)
  const ox = me ? me.rx : cam.x, oy = me ? me.ry : cam.y, range = 1300;
  const cs = Math.cos(-cam.yaw), sn = Math.sin(-cam.yaw);
  const dot = (wx, wy, color, size) => {
    const ux = wx - ox, uy = wy - oy;
    let dx = (ux * cs - uy * sn) / range * R, dy = (ux * sn + uy * cs) / range * R; const d = Math.hypot(dx, dy);
    if (d > R - size) { dx *= (R - size) / d; dy *= (R - size) / d; }
    rctx.fillStyle = color; rctx.beginPath(); rctx.arc(c + dx, c + dy, size, 0, Math.PI * 2); rctx.fill();
    rctx.strokeStyle = 'rgba(51,65,92,0.25)'; rctx.lineWidth = 1; rctx.stroke();
  };
  dot(0, 0, P.coral, 9);
  for (const b of activeBots()) dot(b.rx, b.ry, b.color, 6);
  for (const a of remotes.values()) dot(a.rx, a.ry, a.color, 7);
  if (me) { rctx.fillStyle = P.ink; rctx.beginPath(); rctx.moveTo(c, c - 9); rctx.lineTo(c + 6, c + 6); rctx.lineTo(c - 6, c + 6); rctx.closePath(); rctx.fill(); }
}

/* =========================================================
 * 네트워크 (BroadcastChannel 데모)
 * ========================================================= */
// mode: 'supabase' (실제 멀티플레이) | 'local' (같은 브라우저 탭끼리) | 'offline' (혼자 유영)
const net = {
  mode: 'offline', connected: false, sb: null, rt: null, ch: null,
  get label() { return this.mode === 'supabase' ? (this.connected ? 'Supabase 실시간' : '재연결 중') : this.mode === 'local' ? '탭 간 동기화 (로컬)' : '혼자 유영 모드'; },
  async init() {
    if (CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY) {
      try {
        const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.110.0/+esm');
        this.sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
        const rt = this.sb.channel('room:mini-oz-main', { config: { broadcast: { self: false }, presence: { key: myId } } });
        rt.on('broadcast', { event: 'm' }, ({ payload }) => onNet(payload));
        // 탭을 닫거나 연결이 끊기면 서버가 감지해서 퇴장 처리
        rt.on('presence', { event: 'leave' }, ({ key }) => {
          const a = remotes.get(key);
          if (a && entered) { addLog({ sys: `${a.nickname}님이 광장을 떠났어요` }); removeRemote(key); }
        });
        await new Promise((resolve, reject) => {
          const to = setTimeout(() => reject(new Error('TIMED_OUT')), 10000);
          let first = true;
          rt.subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              const wasDown = !this.connected && !first;
              this.connected = true;
              if (first) { first = false; clearTimeout(to); resolve(); }
              if (wasDown && entered) { toast('실시간 서버에 다시 연결됐어요'); this.announce(); }
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
              if (first) { first = false; clearTimeout(to); reject(new Error(status)); return; }
              if (this.connected && entered) toast('현재 혼자 유영 모드(오프라인 연습 공간)로 전환되었습니다');
              this.connected = false;
            }
          });
        });
        this.rt = rt; this.mode = 'supabase';
        if (entered) this.announce();
        return;
      } catch (e) {
        console.warn('[MINI OZ] Supabase 실시간 연결 실패 → 로컬 모드로 전환', e);
      }
    }
    try {
      if ('BroadcastChannel' in window) { this.ch = new BroadcastChannel('room:mini-oz-main'); this.ch.onmessage = (e) => onNet(e.data); this.mode = 'local'; this.connected = true; }
    } catch { this.ch = null; }
    if (entered && this.mode === 'offline') toast('현재 혼자 유영 모드(오프라인 연습 공간)로 전환되었습니다');
  },
  send(type, data = {}) {
    const msg = { type, from: myId, ...data };
    try {
      if (this.mode === 'supabase' && this.connected) this.rt.send({ type: 'broadcast', event: 'm', payload: msg });
      else if (this.ch) this.ch.postMessage(msg);
    } catch { /* 무시 */ }
  },
  // 입장(또는 재연결) 알림: 프로필 방송 + Presence 등록
  announce() {
    if (!me) return;
    this.send('join', { profile: profileOf(me) });
    if (this.mode === 'supabase' && this.connected) this.rt.track({ nickname: me.nickname, at: Date.now() }).catch(() => {});
  },
};
// 이동 좌표 전송 간격: 서버 메시지 한도를 아끼기 위해 Supabase에서는 조금 더 느슨하게
const posInterval = () => (net.mode === 'supabase' ? 150 : 80);

/* ---------- DB (Supabase 있으면 테이블, 없으면 이 브라우저 localStorage) ---------- */
const db = {
  async listNotes() {
    if (net.sb) {
      const { data, error } = await net.sb.from('guestbook_notes').select('author_nickname, author_color, content, created_at').order('created_at', { ascending: false }).limit(100);
      if (!error) return data.map((n) => ({ author: n.author_nickname, color: n.author_color, content: n.content, at: Date.parse(n.created_at) }));
      console.warn('[MINI OZ] 방명록 불러오기 실패', error);
    }
    return getNotes().slice().reverse();
  },
  async addNote(n) {
    if (net.sb) {
      const { error } = await net.sb.from('guestbook_notes').insert({ author_nickname: n.author, author_color: n.color, content: n.content });
      if (error) throw error;
      return;
    }
    const list = getNotes(); list.push(n); store.set('minioz.guestbook', list.slice(-200));
  },
  async announcements() {
    if (net.sb) {
      const { data, error } = await net.sb.from('world_announcements').select('title, body').eq('is_active', true).order('id');
      if (!error && data.length) return data;
    }
    return ANNOUNCEMENTS;
  },
};
function onNet(m) {
  if (!m || m.from === myId || !entered) return;
  const t = now();
  let a = remotes.get(m.from);
  if (a) a.lastSeen = t;
  switch (m.type) {
    case 'join': {
      const isNew = !a;
      a = upsertRemote(m.profile);
      if (!m.reply) {
        net.send('join', { profile: profileOf(me), reply: true });
        if (isNew) { addLog({ sys: `${a.nickname}님이 광장에 들어왔어요` }); addRipple(a.x, a.y, P.mint, 180, 1400, a.alt); sfx.play(520); }
      }
      break;
    }
    case 'sync': net.send('join', { profile: profileOf(me), reply: true }); break;
    case 'pos': if (!a) { net.send('sync'); return; } a.x = m.x; a.y = m.y; if (typeof m.alt === 'number') a.alt = m.alt; break;
    case 'hb': if (!a) net.send('sync'); break;
    case 'profile': if (a) { Object.assign(a, pickProfile(m.profile)); attachAvatar(a); a.spawnAt = t; } break;
    case 'chat': if (a) { say(a, m.text); addLog({ who: a.nickname, color: a.color, text: m.text }); sfx.play(880, 0.08); } break;
    case 'whisper': if (a && m.to === myId) receiveWhisper(a, m.text); break;
    case 'wave': addRipple(m.x, m.y, m.color || P.cyan, 200, 1400, m.alt ?? 1.2); sfx.play(440, 0.25, 'triangle'); break;
    case 'leave': if (a) { addLog({ sys: `${a.nickname}님이 광장을 떠났어요` }); removeRemote(m.from); } break;
    case 'guestbook': if (holoKind === 'guestbook') openGuestbook(); break;
  }
}
function upsertRemote(p) {
  let a = remotes.get(p.id);
  if (!a) { a = makeAvatar(p, 'remote'); remotes.set(p.id, a); attachAvatar(a); }
  else {
    const changed = JSON.stringify(a.avatar) !== JSON.stringify(specOf(p));
    Object.assign(a, pickProfile(p)); a.x = p.x; a.y = p.y; if (typeof p.alt === 'number') a.alt = p.alt;
    if (changed) attachAvatar(a);
  }
  return a;
}
function removeRemote(id) {
  const a = remotes.get(id); if (a) detachAvatar(a);
  remotes.delete(id);
  if (popupFor === id) closePopup();
  if (whisperWith === id) closeWhisper();
}
let lastSent = { x: 0, y: 0, alt: 0, t: 0 }, lastHb = 0;
setInterval(() => {
  if (!entered || !me) return;
  const t = now();
  // 이동 동기화: 매 프레임이 아니라 80~150ms 간격으로만 전송, 받는 쪽은 보간해서 부드럽게 그림
  const moved = Math.hypot(me.x - lastSent.x, me.y - lastSent.y, me.alt - lastSent.alt) > 1;
  if (t - lastSent.t >= posInterval() - 5 && moved) { net.send('pos', { x: Math.round(me.x), y: Math.round(me.y), alt: Math.round(me.alt) }); lastSent = { x: me.x, y: me.y, alt: me.alt, t }; }
  else if (t - lastHb > 3000) { net.send('hb'); lastHb = t; }
  // 30초 이상 응답 없는 유령 아바타 정리
  for (const [id, a] of remotes) if (t - a.lastSeen > GHOST_TIMEOUT) removeRemote(id);
}, 80);
window.addEventListener('pagehide', () => { if (entered) net.send('leave'); });

/* =========================================================
 * NPC (데모 분위기용)
 * ========================================================= */
const BOT_DEFS = [
  { nickname: '구름', status: '오늘은 그냥 떠다니는 중', avatar: { species: 'sheep', eyes: 'sleepy', mouth: 'cat', top: 'scarf', outfitColor: '#92d9e8', bodyColor: '#ffffff', extras: ['halo'] } },
  { nickname: '민트초코', status: '과제 끝!', avatar: { species: 'cat', eyes: 'sparkle', mouth: 'cat', top: 'hoodie', outfitColor: '#7fdc9a', bodyColor: '#8a5a3c', accentColor: '#fae587', extras: ['headphones'] } },
  { nickname: '루나', status: '도서관 가는 길', avatar: { species: 'human', head: 'round', eyes: 'calm', mouth: 'smile', top: 'robe', outfitColor: '#b9a7f5', bodyColor: '#2c2c3a', accentColor: '#fae587', faceAcc: 'glasses', extras: ['star'] } },
  { nickname: '코랄', status: '멘토링 대기 중', avatar: { species: 'fox', eyes: 'wink', mouth: 'teeth', top: 'jacket', outfitColor: '#de647a', bodyColor: '#ffb38a', accentColor: '#2c2c3a', faceAcc: 'sunglasses', extras: ['belt'] } },
];
const BOT_LINES = ['안녕하세요~', '여기 진짜 하얗다', '타워 코어 색 예쁘다', '방명록 남기고 가요!', '하늘 정원 가봤어요?', '수면 아래 라운지 조용해서 좋아요', '파동 보내볼게요 〰', '구름 전망대 높다…', '같이 날아다녀요'];
const BOT_REPLIES = ['오 반가워요!', 'ㅎㅎ 좋아요', '저도 방금 왔어요', '방명록 써보셨어요?', '나중에 같이 하늘 정원 가요', '귓속말 신기하다'];
const GUIDE_TIPS = [
  '중앙 타워를 클릭하면 공지와 접속자 목록이 보여요.',
  'Space로 위로, Shift로 아래로 날 수 있어요.',
  '화면을 드래그하면 시점을 위아래·좌우로 돌릴 수 있어요.',
  '수면 아래로 내려가면 라운지와 타워 뿌리가 있어요.',
  '회전하는 링 위의 카드를 클릭하면 그쪽으로 날아가요.',
  '다른 아바타를 클릭하면 귓속말을 보낼 수 있어요.',
];
function spawnBots() {
  BOT_DEFS.forEach((d, i) => {
    const an = (i / BOT_DEFS.length) * Math.PI * 2 + 0.6, r = rand(420, 750);
    const b = makeAvatar({ ...d, id: 'bot-' + i, x: Math.cos(an) * r, y: Math.sin(an) * r, alt: rand(30, 260) }, 'bot');
    b.nextMoveAt = now() + rand(500, 3000); b.nextChatAt = now() + rand(5000, 16000); b.target = null;
    bots.push(b);
  });
  const g = makeAvatar({ nickname: 'OZ 가이드', status: '무엇이든 물어보세요', avatar: { species: 'robot', eyes: 'half', mouth: 'smile', bodyColor: '#ffffff', outfitColor: '#92d9e8', accentColor: '#fae587', top: 'cape', extras: ['halo', 'bowtie'] }, id: 'guide', x: 170, y: 260, alt: 70 }, 'guide');
  g.tipIdx = 0; g.lastTipAt = 0; bots.push(g);
}
const activeBots = () => (settings.npc ? bots : []);
function randomBotTarget() {
  if (Math.random() < 0.35) { const isl = pick(ISLANDS); const a = rand(0, Math.PI * 2), r = rand(0, isl.r * 0.6); return { x: isl.x + Math.cos(a) * r, y: isl.y + Math.sin(a) * r, alt: isl.h + ISLAND_TOP + AV_R + 10 }; }
  const an = Math.random() * Math.PI * 2, r = rand(260, 1100);
  return { x: Math.cos(an) * r, y: Math.sin(an) * r, alt: rand(-350, 560) };
}
function updateBots(dt, t) {
  for (const b of bots) {
    if (!settings.npc) { if (b.o3) detachAvatar(b); continue; }
    let dv = [0, 0, 0, 0];
    if (b.kind === 'guide') {
      dv = desiredTo(b, 170 + Math.cos(t / 3000) * 40, 260 + Math.sin(t / 3000) * 20, 80, 70 + Math.sin(t / 2000) * 10);
      if (me && entered && Math.hypot(me.x - b.x, me.y - b.y, me.alt - b.alt) < 190 && t - b.lastTipAt > 9000) { say(b, GUIDE_TIPS[b.tipIdx++ % GUIDE_TIPS.length]); b.lastTipAt = t; }
    } else {
      if (!b.target && t > b.nextMoveAt) b.target = randomBotTarget();
      if (b.target) {
        dv = desiredTo(b, b.target.x, b.target.y, 150, b.target.alt);
        if (dv[2] < 8) { b.target = null; b.nextMoveAt = t + rand(2000, 7000); }
      }
      if (t > b.nextChatAt) {
        b.nextChatAt = t + rand(14000, 30000);
        if (Math.random() < 0.25) addRipple(b.x, b.y, b.color === '#ffffff' ? P.cyan : b.color, 150, 1400, b.alt); else say(b, pick(BOT_LINES));
      }
    }
    physics(b, dv[0], dv[1], dt, dv[3]); updateTrail(b, t); updateBlink(b, t);
  }
}

/* =========================================================
 * 루프
 * ========================================================= */
let lastT = now();
let hoverThing = null;
let lastZone = '';
function zoneOf(a) {
  for (const isl of ISLANDS) if (Math.hypot(a.x - isl.x, a.y - isl.y) < isl.r + 80 && Math.abs(a.alt - isl.h) < 220) return isl.label;
  const d = Math.hypot(a.x, a.y);
  if (d < 220 && a.alt < 0) return '타워 뿌리';
  if (d < 220) return '중앙 코어 타워';
  if (d < 470 && a.alt > 60 && a.alt < 260) return '회전 궤도 링';
  if (a.alt < 0) return '수면 아래';
  return a.alt > 400 ? '높은 하늘' : '자유 유영 광장';
}
const nearTower = (a) => towerRadiusAt(a.alt) > 0 && Math.hypot(a.x, a.y) < towerRadiusAt(a.alt) + AV_R + 90;

function updateMe(dt, t) {
  // 키보드/조이스틱 입력을 카메라 방향 기준으로 변환 (+ Space/Shift 로 상승·하강)
  const ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0) + joy.x;
  const iy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0) + joy.y;
  const iz = (keys.rise ? 1 : 0) - (keys.fall ? 1 : 0);
  let dvx = 0, dvy = 0, dvh = 0;
  const im = Math.hypot(ix, iy);
  if (im > 0.12 || iz) {
    moveTarget = null; pendingObj = null;
    if (im > 0.12) {
      const f = -iy / Math.max(1, im), r = ix / Math.max(1, im);
      const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
      dvx = (fx * f + rx * r) * SPEED; dvy = (fz * f + rz * r) * SPEED;
    }
    dvh = iz * SPEED * 0.85;
  } else {
    if (pendingObj) {
      const p = approachPoint(ringPos(pendingObj, t)); moveTarget = p;
      if (Math.hypot(me.x - p.x, me.y - p.y, me.alt - p.h) < 45) { const o = pendingObj; pendingObj = null; moveTarget = null; openObject(o); }
    }
    if (moveTarget) {
      const [vx, vy, d, vh] = desiredTo(me, moveTarget.x, moveTarget.y, SPEED * 1.15, moveTarget.h);
      dvx = vx; dvy = vy; dvh = vh;
      if (d < 4 && !pendingObj) moveTarget = null;
    }
  }
  physics(me, dvx, dvy, dt, dvh); updateTrail(me, t); updateBlink(me, t);
}
function updateRemotes(dt, t) {
  for (const a of remotes.values()) {
    const k = Math.min(1, dt * 9); // 받은 좌표로 부드럽게 보간(Interpolation)
    const nrx = a.rx + (a.x - a.rx) * k, nry = a.ry + (a.y - a.ry) * k, nra = a.ralt + (a.alt - a.ralt) * k;
    const pvx = a.vx, pvy = a.vy, idt = 1 / Math.max(dt, 0.001);
    a.vx = (nrx - a.rx) * idt; a.vy = (nry - a.ry) * idt; a.vh = (nra - a.ralt) * idt;
    a.rx = nrx; a.ry = nry; a.ralt = nra;
    updateLean(a, (a.vx - pvx) * idt * 0.3, (a.vy - pvy) * idt * 0.3, dt);
    updateYaw(a, dt); updateTrail(a, t); updateBlink(a, t);
  }
}

function placeLabel(el, x, h, z) {
  const s = project(x, h, z, true);
  el.style.display = s.visible ? '' : 'none';
  el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, 0)`;
}
function updateWorld(t) {
  // 타워
  const pulse = (Math.sin(t / 500) + 1) / 2;
  core.material.emissiveIntensity = 0.6 + pulse * 0.6; core.scale.setScalar(1 + pulse * 0.06);
  coreGlow.material.opacity = 0.35 + pulse * 0.35;
  corePulse.scale.setScalar(1 + pulse * 0.35); corePulse.material.opacity = 0.6 - pulse * 0.45;
  corePulse.lookAt(camera.position);
  halo.position.y = SPHERE_Y + 200 + Math.sin(t / 700) * 6; halo.rotation.z = t / 3000;
  for (const w of wings) { w.pivot.rotation.z = Math.sin(t / 1100) * 0.07; w.pivot.rotation.y = Math.sin(t / 900) * 0.1; }
  for (const r of tileRings) r.g.rotation.y = (t / 1000) * r.speed;
  burst.rotation.y = cam.yaw; burstSpin.rotation.z = t / 40000;
  for (const k of trinkets) { k.m.position.z = k.base.z + Math.sin(t / 900 + k.ph) * 8; k.m.rotation.y = t / 1500 + k.ph; k.m.rotation.x = Math.sin(t / 2000 + k.ph) * 0.4; }
  towerShell.material.emissive = hoverThing === 'tower' ? col(P.cyan) : col('#000000');
  towerShell.material.emissiveIntensity = hoverThing === 'tower' ? 0.4 : 0;
  shellRim.rotation.y = t / 8000;
  // 링
  ringBeads.forEach((b) => { const a = b.a + t / 5000; b.m.position.set(Math.cos(a) * RING.r, 0, Math.sin(a) * RING.r); });
  RING_OBJECTS.forEach((o, i) => {
    const p = ringPos(o, t);
    o.obj.position.set(p.x, p.h, p.y);
    const hover = hoverThing === o; o.obj.scale.setScalar(hover ? 1.18 : 1);
    if (o.billboard) o.billboard.lookAt(camera.position);
    if (o.billboardGroup) { o.obj.lookAt(camera.position); o.spin.rotation.z = t / 700; o.spin2.rotation.z = -t / 500; }
    else if (o.spin) o.spin.rotation.y = t / 1500;
    placeLabel(objLabels[i], p.x, p.h - 34, p.y);
  });
  // 공중섬: 천천히 오르내림
  ISLANDS.forEach((isl, i) => {
    isl.obj.position.y = isl.h + Math.sin(t / 2600 + i) * 4;
    if (isl.spin) { isl.spin.rotation.y = t / 900; isl.spin.position.y = 175 + Math.sin(t / 700) * 6; }
    placeLabel(islandLabels[i], isl.x, isl.h + 70, isl.y);
  });
  // 수면 동심원
  const cyc = (t % 5000) / 5000; waterRing.scale.setScalar(140 + cyc * 900); waterRing.material.opacity = 0.45 * (1 - cyc);
}

const camTarget = new THREE.Vector3(), camDir = new THREE.Vector3(), camRay = new THREE.Raycaster();
function updateCamera(dt, t) {
  const fx = entered && me ? me.rx : 0;
  const fz = entered && me ? me.ry : 0;
  const fa = entered && me ? me.h : 170;
  if (!entered) cam.yaw += dt * 0.06;
  const k = Math.min(1, dt * 4);
  cam.x += (fx - cam.x) * k; cam.y += (fz - cam.y) * k; cam.alt += (fa - cam.alt) * k;
  const d = cam.dist, p = cam.pitch;
  const target = camTarget.set(cam.x, cam.alt + 18, cam.y);
  camDir.set(Math.sin(cam.yaw) * Math.cos(p), Math.sin(p), Math.cos(cam.yaw) * Math.cos(p));
  // 섬이 시야를 가리면 카메라를 그 앞까지 당김
  let dd = d;
  if (entered) { camRay.set(target, camDir); camRay.far = d; const hit = camRay.intersectObjects(camBlockers, false)[0]; if (hit) dd = Math.max(60, hit.distance - 12); }
  camera.position.copy(target).addScaledVector(camDir, dd);
  camera.lookAt(target);
  // 그림자 카메라가 플레이어를 따라가도록
  sun.position.set(cam.x + 300, cam.alt + 900, cam.y + 420); sun.target.position.set(cam.x, cam.alt - 200, cam.y);
}

function step() {
  const t = now();
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  if (entered && me) updateMe(dt, t);
  updateBots(dt, t);
  updateRemotes(dt, t);
  updateCamera(dt, t);
  updateWorld(t);
  updateParticles(t);
  updateRipples(t);

  const avatars = [...activeBots(), ...remotes.values()];
  if (entered && me) avatars.push(me);
  for (const a of avatars) syncAvatar3D(a, t);

  targetMarker.visible = !!(moveTarget && entered && !pendingObj);
  if (targetMarker.visible) {
    targetMarker.position.set(moveTarget.x, moveTarget.h, moveTarget.y);
    targetMarker.userData.ring.scale.setScalar(1 + ((t % 900) / 900) * 0.8);
    targetMarker.userData.ring.lookAt(camera.position);
  }
  // 고도 가이드: 내 아바타에서 수면까지 점선
  altLine.visible = altDot.visible = !!(entered && me && Math.abs(me.alt) > 60);
  if (altLine.visible) {
    altLine.position.set(me.rx, 0, me.ry); altLine.scale.set(1, me.h - Math.sign(me.h) * AV_R, 1); altLine.computeLineDistances();
    altDot.position.set(me.rx, 1.5, me.ry);
  }
  const sel = findAvatar(popupFor || whisperWith);
  selectMarker.visible = !!sel;
  if (sel) { selectMarker.position.set(sel.rx, sel.h, sel.ry); selectMarker.rotation.set(Math.PI / 2, 0, t / 800); }

  renderer.render(scene, camera);
  updateLabels(avatars, t);
  drawRadar();
  updateHud();
  positionPopup();
}
function frame() { step(); requestAnimationFrame(frame); }

function updateHud() {
  $('#online-count').textContent = (entered ? 1 : 0) + remotes.size + activeBots().length;
  if (entered && me) {
    const z = `${zoneOf(me)} · 고도 ${Math.round(me.alt)}`;
    if (z !== lastZone) { $('#zone').textContent = z; lastZone = z; }
    const near = nearTower(me);
    $('#hint').classList.toggle('hidden', !(near && !holoKind));
    if (near) $('#hint').textContent = 'E 키 또는 타워를 클릭하면 홀로그램 안내가 열려요';
  }
}

function resize() {
  W = innerWidth; H = innerHeight;
  renderer.setSize(W, H); camera.aspect = W / H; camera.updateProjectionMatrix();
  if (!entered) cam.dist = W < 700 ? 1500 : 1250;
}
addEventListener('resize', resize);

/* =========================================================
 * 입력 — 드래그: 시점 회전 / 클릭(탭): 이동·선택 / 휠: 줌
 * ========================================================= */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function hitTest(sx, sy) {
  ndc.set((sx / W) * 2 - 1, -(sy / H) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const avatarBodies = [...activeBots(), ...remotes.values(), ...(me ? [me] : [])].filter((a) => a.o3).map((a) => a.o3.body);
  const hits = raycaster.intersectObjects([...avatarBodies, ...pickables], false);
  for (const h of hits) {
    const d = h.object.userData.pick; if (!d) continue;
    if (d.type === 'avatar') return d.a === me ? { type: 'me' } : { type: 'avatar', a: d.a };
    if (d.type === 'surface') return { type: 'point', w: { x: h.point.x, y: h.point.z, h: h.point.y + AV_R + 8 } };
    return d;
  }
  // 수면을 클릭하면 수면 바로 위(또는 아래)로
  const p = new THREE.Vector3();
  const side = camera.position.y >= 0 ? 1 : -1;
  if (raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) && Math.hypot(p.x, p.z) < WORLD_R + 50) return { type: 'point', w: { x: p.x, y: p.z, h: side * (AV_R + 20) } };
  // 허공을 클릭하면 그 방향으로 날아감
  const far = raycaster.ray.at(cam.dist + 450, new THREE.Vector3());
  return { type: 'point', w: { x: far.x, y: far.z, h: clamp(far.y, ALT_MIN, ALT_MAX) } };
}

function clickAt(sx, sy) {
  closePopup();
  const h = hitTest(sx, sy);
  if (h.type === 'avatar') { openPopup(h.a); return; }
  if (h.type === 'me') { openCustomize(); return; }
  if (h.type === 'obj') { pendingObj = h.o; sfx.play(700, 0.1); return; }
  if (h.type === 'tower') {
    pendingObj = null; const d = Math.hypot(me.x, me.y) || 1, r = towerRadiusAt(me.alt) + 90;
    moveTarget = { x: (me.x / d) * Math.max(r, 160), y: (me.y / d) * Math.max(r, 160), h: me.alt };
    openTower(); return;
  }
  if (h.type === 'point') { pendingObj = null; moveTarget = h.w; }
}

let ptr = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  document.activeElement?.blur?.();
  ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, button: e.button };
  try { canvas.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 등 */ }
});
canvas.addEventListener('pointermove', (e) => {
  if (ptr && ptr.id === e.pointerId) {
    const dx = e.clientX - ptr.lx, dy = e.clientY - ptr.ly;
    if (!ptr.moved && Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y) > 6) ptr.moved = true;
    if (ptr.moved) {
      cam.yaw -= dx * 0.0065;
      cam.pitch = clamp(cam.pitch + dy * 0.005, -1.25, 1.4); // 아래에서 올려다보기 ~ 위에서 내려다보기
      canvas.style.cursor = 'grabbing';
    }
    ptr.lx = e.clientX; ptr.ly = e.clientY;
    return;
  }
  if (!entered) return;
  const h = hitTest(e.clientX, e.clientY);
  hoverThing = h.type === 'obj' ? h.o : h.type === 'tower' ? 'tower' : null;
  canvas.style.cursor = ['avatar', 'me', 'obj', 'tower'].includes(h.type) ? 'pointer' : 'grab';
});
const endPtr = (e) => {
  if (!ptr || ptr.id !== e.pointerId) return;
  if (!ptr.moved && ptr.button === 0 && entered && e.type === 'pointerup') clickAt(e.clientX, e.clientY);
  ptr = null; canvas.style.cursor = 'grab';
};
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(e.deltaY * 0.0011), 220, 2200); }, { passive: false });

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'rise', ShiftLeft: 'fall', ShiftRight: 'fall', KeyC: 'fall',
};
addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '');
  if (e.key === 'Escape') { closeHolo(); closePopup(); if (typing) document.activeElement.blur(); return; }
  if (typing || !entered) return;
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  else if (e.key === 'Enter') { $('#chat-input').focus(); e.preventDefault(); }
  else if (e.code === 'KeyQ') cam.yaw += 0.25;
  else if (e.code === 'KeyR') cam.yaw -= 0.25;
  else if (e.code === 'KeyE' && me && nearTower(me)) openTower();
});
addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// 모바일 조이스틱 + 상승/하강 버튼
(() => {
  const el = $('#joystick'), knob = el.querySelector('.knob');
  let active = false;
  const move = (e) => {
    const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = e.clientX - cx, dy = e.clientY - cy; const max = r.width / 2 - 10; const d = Math.hypot(dx, dy);
    if (d > max) { dx *= max / d; dy *= max / d; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`; joy.x = dx / max; joy.y = dy / max;
  };
  el.addEventListener('pointerdown', (e) => { active = true; el.setPointerCapture(e.pointerId); move(e); });
  el.addEventListener('pointermove', (e) => { if (active) move(e); });
  const end = () => { active = false; joy.x = joy.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  for (const [sel, k] of [['#fly-up', 'rise'], ['#fly-down', 'fall']]) {
    const b = $(sel);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); keys[k] = true; b.setPointerCapture(e.pointerId); });
    const off = () => { keys[k] = false; };
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
  }
})();

/* =========================================================
 * 채팅 / 파동 / 귓속말
 * ========================================================= */
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16); const f = (v) => clamp(Math.round(v + 255 * amt), 0, 255);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
const chatLog = [];
function addLog(entry) {
  chatLog.push(entry); if (chatLog.length > 40) chatLog.shift();
  const el = $('#chat-log');
  el.innerHTML = chatLog.slice(-20).map((m) => m.sys
    ? `<div class="sys">· ${esc(m.sys)}</div>`
    : `<div><span class="who" style="color:${m.color === '#ffffff' ? P.cyanDeep : esc(shade(m.color, -0.25))}">${esc(m.who)}</span>${esc(m.text)}</div>`).join('');
  el.scrollTop = el.scrollHeight;
}
$('#chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#chat-input'); const text = input.value.trim();
  if (!text || !me) return;
  if (now() - lastChatAt < CHAT_COOLDOWN) { toast('채팅은 1.5초에 한 번 보낼 수 있어요'); return; }
  lastChatAt = now();
  say(me, text); addLog({ who: me.nickname, color: me.color, text });
  net.send('chat', { text }); sfx.play(880, 0.08);
  input.value = '';
  const near = activeBots().filter((b) => b.kind === 'bot' && dist(b.x, b.y, me.x, me.y) < 320);
  if (near.length && Math.random() < 0.7) { const b = pick(near); setTimeout(() => say(b, pick(BOT_REPLIES)), rand(900, 1800)); }
});
function sendWave(x, y, color, alt = 1.2) {
  if (now() - lastWaveAt < WAVE_COOLDOWN) { toast('파동은 2초에 한 번 보낼 수 있어요'); return false; }
  lastWaveAt = now();
  addRipple(x, y, color, 200, 1400, alt); net.send('wave', { x: Math.round(x), y: Math.round(y), alt: Math.round(alt), color }); sfx.play(440, 0.25, 'triangle');
  const btn = $('#wave-btn'); btn.classList.add('cooling'); setTimeout(() => btn.classList.remove('cooling'), WAVE_COOLDOWN);
  return true;
}
$('#wave-btn').addEventListener('click', () => { if (me) sendWave(me.x, me.y, me.color === '#ffffff' ? P.cyan : me.color, me.alt); });

function findAvatar(id) { if (!id) return null; return remotes.get(id) || (settings.npc ? bots.find((b) => b.id === id) : null) || null; }
function openWhisper(a) {
  whisperWith = a.id; closePopup();
  $('#whisper').classList.remove('hidden');
  $('#whisper-name').textContent = `${a.nickname}님과 귓속말`;
  $('#whisper-dot').style.background = a.color;
  renderWhisper(); setTimeout(() => $('#whisper-input').focus(), 30);
}
function closeWhisper() { whisperWith = null; $('#whisper').classList.add('hidden'); }
function renderWhisper() {
  const list = whisperThreads.get(whisperWith) || [];
  $('#whisper-log').innerHTML = list.length ? list.map((m) => `<div class="msg ${m.me ? 'me' : ''}">${esc(m.text)}</div>`).join('') : '<div class="empty">이 대화는 두 사람에게만 보여요.</div>';
  const el = $('#whisper-log'); el.scrollTop = el.scrollHeight;
}
function pushWhisper(id, msg) { if (!whisperThreads.has(id)) whisperThreads.set(id, []); whisperThreads.get(id).push(msg); }
function receiveWhisper(a, text) {
  pushWhisper(a.id, { me: false, text }); sfx.play(990, 0.1);
  if (whisperWith === a.id) renderWhisper(); else toast(`💬 ${a.nickname}님의 귓속말: ${text}`, () => openWhisper(a));
}
$('#whisper-close').addEventListener('click', closeWhisper);
$('#whisper-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#whisper-input'); const text = input.value.trim(); const a = findAvatar(whisperWith);
  if (!text || !a) return;
  pushWhisper(a.id, { me: true, text }); renderWhisper(); input.value = '';
  if (a.kind === 'remote') net.send('whisper', { to: a.id, text });
  else setTimeout(() => receiveWhisper(a, a.kind === 'guide' ? pick(GUIDE_TIPS) : pick(BOT_REPLIES)), rand(900, 1600));
});

/* ---------- 프로필 팝업 ---------- */
function openPopup(a) {
  popupFor = a.id;
  const el = $('#profile-pop');
  const tag = a.kind === 'bot' ? '<span class="tag">NPC</span>' : a.kind === 'guide' ? '<span class="tag">안내원</span>' : '<span class="tag" style="background:rgba(42,247,134,.2);color:#13a45a">접속 중</span>';
  el.innerHTML = `<h4><span class="w-dot" style="background:${esc(a.color)}"></span>${esc(a.nickname)} ${tag}</h4>
    <p>${esc(a.status || '상태 메시지가 없어요')}</p>
    <div class="row"><button class="btn small" data-pop="whisper">귓속말</button><button class="btn small" data-pop="wave">〰 파동</button></div>`;
  el.classList.remove('hidden');
  el.querySelector('[data-pop=whisper]').onclick = () => openWhisper(a);
  el.querySelector('[data-pop=wave]').onclick = () => { if (sendWave(a.rx, a.ry, P.yellow, a.ralt)) closePopup(); };
  positionPopup();
}
function closePopup() { popupFor = null; $('#profile-pop').classList.add('hidden'); }
function positionPopup() {
  if (!popupFor) return;
  const a = findAvatar(popupFor); if (!a) { closePopup(); return; }
  const s = project(a.rx, (a.h || FLOAT_H) + (a.o3 ? a.o3.ch.top + 14 : AV_R + 30), a.ry);
  const el = $('#profile-pop');
  el.style.left = clamp(s.x, 115, W - 115) + 'px'; el.style.top = clamp(s.y, 150, H) + 'px';
}

/* =========================================================
 * 홀로그램 패널
 * ========================================================= */
let holoKind = null;
function openHolo(kind, html) { holoKind = kind; $('#holo-body').innerHTML = html; $('#holo').classList.remove('hidden'); sfx.play(620, 0.18); }
function closeHolo() { holoKind = null; $('#holo').classList.add('hidden'); }
$('#holo-close').addEventListener('click', closeHolo);
$('#holo').addEventListener('pointerdown', (e) => { if (e.target.id === 'holo') closeHolo(); });

function peopleList() {
  const all = [];
  if (me) all.push({ color: me.color, status: me.status, label: me.nickname + ' (나)' });
  for (const a of remotes.values()) all.push({ color: a.color, status: a.status, label: a.nickname });
  for (const b of activeBots()) all.push({ color: b.color, status: b.status, label: b.nickname + (b.kind === 'guide' ? ' · 안내원' : ' · NPC') });
  return all.map((a) => `<li><span class="c" style="background:${esc(a.color)}"></span>${esc(a.label)}<span class="s">${esc(a.status || '')}</span></li>`).join('');
}
async function openTower() {
  const realCount = 1 + remotes.size;
  const notices = await db.announcements();
  const ok = net.mode !== 'offline' && net.connected;
  openHolo('tower', `
    <h3><span class="w-dot" style="background:${P.coral}"></span>중앙 코어 타워</h3>
    <p class="sub">세계의 중심 랜드마크 · 현재 서버 상태와 공지를 안내합니다.</p>
    <div class="kpi">
      <div><b>${realCount + activeBots().length}</b><small>유영 중 (실제 ${realCount} · NPC ${activeBots().length})</small></div>
      <div><b style="color:${ok ? '#13a45a' : P.coral}">${ok ? '정상' : '혼자 모드'}</b><small>${esc(net.label)}</small></div>
    </div>
    <h5>공지사항</h5>
    <ul>${notices.map((a) => `<li><span class="t">${esc(a.title)}</span><small>${esc(a.body)}</small></li>`).join('')}</ul>
    <h5>현재 접속자</h5>
    <ul class="people">${peopleList()}</ul>`);
}
function getNotes() {
  return store.get('minioz.guestbook', [
    { author: '구름', color: '#ffffff', content: '하얀 광장 너무 평화롭다 ☁️', at: Date.now() - 86400000 },
    { author: '루나', color: '#b9a7f5', content: '숭실대 도서관 카드 유용해요', at: Date.now() - 3600000 },
    { author: 'OZ 가이드', color: P.cyan, content: '미니 OZ에 오신 걸 환영합니다! 한마디 남겨주세요.', at: Date.now() - 600000 },
  ]);
}
function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return '방금'; if (s < 3600) return `${Math.floor(s / 60)}분 전`; if (s < 86400) return `${Math.floor(s / 3600)}시간 전`; return `${Math.floor(s / 86400)}일 전`;
}
let lastNoteAt = -Infinity;
async function openGuestbook() {
  const draftText = holoKind === 'guestbook' ? ($('#gb-text')?.value || '') : '';
  const notes = await db.listNotes();
  openHolo('guestbook', `
    <h3><span class="w-dot" style="background:${P.yellow}"></span>방명록 오브제</h3>
    <p class="sub">회전 링 위 노란 구슬에 방문자들의 한마디가 보관돼요.</p>
    <form id="gb-form">
      <textarea id="gb-text" maxlength="140" placeholder="광장에 한마디 남기기 (최대 140자)">${esc(draftText)}</textarea>
      <div class="form-row"><span id="gb-count">${draftText.length}/140</span><button class="btn primary small" type="submit">남기기</button></div>
    </form>
    <h5>남겨진 이야기 · ${notes.length}</h5>
    <ul class="notes">${notes.map((n) => `<li style="border-left-color:${esc(n.color === '#ffffff' ? P.cyan : n.color)}"><span class="t">${esc(n.author)} <small>· ${timeAgo(n.at)}</small></span>${esc(n.content)}</li>`).join('')}</ul>`);
  const ta = $('#gb-text');
  ta.addEventListener('input', () => { $('#gb-count').textContent = `${ta.value.length}/140`; });
  $('#gb-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const content = ta.value.trim(); if (!content || !me) return;
    if (now() - lastNoteAt < 10000) { toast('방명록은 10초에 한 번 남길 수 있어요'); return; }
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      await db.addNote({ author: me.nickname, color: me.color, content, at: Date.now() });
      lastNoteAt = now(); ta.value = '';
      net.send('guestbook'); addRipple(me.x, me.y, P.yellow, 140, 1400, me.alt); toast('방명록에 남겼어요 ✎');
      openGuestbook();
    } catch (err) {
      console.warn('[MINI OZ] 방명록 저장 실패', err); toast('방명록 저장에 실패했어요. 잠시 후 다시 시도해 주세요');
      btn.disabled = false;
    }
  });
}
function openResource(o) {
  openHolo('resource', `
    <h3><span class="w-dot" style="background:${o.color}"></span>${esc(o.label)}</h3>
    <p class="sub">회전 링 자료 보관함 · 숭실대 바로가기</p>
    <ul><li><span class="t">${esc(o.label)}</span><small>${esc(o.desc)}</small></li></ul>
    <a class="btn primary link-btn" href="${esc(o.url)}" target="_blank" rel="noopener">새 탭에서 열기 ↗</a>`);
}
function teleportDests() {
  return [
    ...ISLANDS.map((i) => ({ label: i.label, x: i.x, y: i.y, alt: i.h + ISLAND_TOP + AV_R + 12 })),
    { label: '중앙 타워 앞', x: 0, y: 260, alt: 60 },
    { label: '타워 꼭대기', x: 0, y: 150, alt: SPHERE_Y + 150 },
  ];
}
function openTeleport() {
  openHolo('teleport', `
    <h3><span class="w-dot" style="background:${P.cyan}"></span>텔레포트 링</h3>
    <p class="sub">공중섬과 수면 아래까지 빠르게 이동합니다.</p>
    <div class="dests">${teleportDests().map((d, i) => `<button class="btn" data-tp="${i}">${esc(d.label)}</button>`).join('')}</div>`);
  document.querySelectorAll('[data-tp]').forEach((b) => b.addEventListener('click', () => {
    const d = teleportDests()[+b.dataset.tp];
    addRipple(me.x, me.y, P.cyan, 220, 1400, me.alt);
    me.x = me.rx = d.x; me.y = me.ry = d.y; me.alt = me.ralt = d.alt; me.vx = me.vy = me.vh = 0; me.trail = []; me.spawnAt = now();
    moveTarget = null; cam.x = d.x; cam.y = d.y; cam.alt = d.alt;
    addRipple(d.x, d.y, P.cyan, 220, 1400, d.alt); sfx.play(330, 0.35, 'triangle');
    closeHolo();
  }));
}
function openObject(o) { if (o.id === 'guestbook') openGuestbook(); else if (o.id === 'teleport') openTeleport(); else openResource(o); }
function openSettings() {
  openHolo('settings', `
    <h3>⚙ 설정</h3>
    <p class="sub">데모 환경 설정</p>
    <label class="toggle">효과음 <input type="checkbox" id="s-sound" ${settings.sound ? 'checked' : ''}></label>
    <label class="toggle">NPC 아바타 표시 <input type="checkbox" id="s-npc" ${settings.npc ? 'checked' : ''}></label>
    <h5>발표회용 QR 입장</h5>
    <div class="qr" id="qr"></div>
    <div class="url">${esc(location.href)}</div>
    <p class="sub" style="margin-top:8px">${/localhost|127\.0\.0\.1|^file:/.test(location.href) ? '지금은 이 PC에서만 열리는 주소예요. 다른 기기에서 접속하려면 Vercel 등에 배포한 주소로 QR을 만들어야 해요.' : '휴대폰 카메라로 찍으면 바로 입장할 수 있어요.'}</p>`);
  $('#s-sound').addEventListener('change', (e) => { settings.sound = e.target.checked; store.set('minioz.settings', settings); sfx.play(660); });
  $('#s-npc').addEventListener('change', (e) => { settings.npc = e.target.checked; store.set('minioz.settings', settings); });
  try { if (window.QRCode) new window.QRCode($('#qr'), { text: location.href, width: 168, height: 168, colorDark: P.ink, colorLight: '#ffffff' }); else $('#qr').textContent = 'QR 라이브러리를 불러오지 못했어요'; } catch { $('#qr').textContent = 'QR 생성 실패'; }
}
document.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => {
  if (!entered) return;
  const k = b.dataset.action;
  if (k === 'customize') openCustomize(); else if (k === 'guestbook') openGuestbook(); else if (k === 'settings') openSettings();
}));

function toast(text, onClick) {
  const el = document.createElement('div');
  el.className = 'toast' + (onClick ? ' click' : ''); el.textContent = text;
  if (onClick) el.addEventListener('click', () => { onClick(); el.remove(); });
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), onClick ? 6000 : 3200);
}

/* =========================================================
 * 입장 게이트 / 아바타 꾸미기 (3D 미리보기)
 * ========================================================= */
const draft = (() => {
  const p = profile ? pickProfile(profile) : { nickname: '', status: '', avatar: randomSpec() };
  return { nickname: p.nickname, status: p.status, avatar: p.avatar };
})();

const pCanvas = $('#preview');
const pRenderer = new THREE.WebGLRenderer({ canvas: pCanvas, antialias: true, alpha: true });
pRenderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
pRenderer.setSize(240, 240, false);
pRenderer.outputColorSpace = THREE.SRGBColorSpace;
const pScene = new THREE.Scene();
pScene.add(new THREE.HemisphereLight(0xffffff, 0xd4dfea, 1.2));
const pSun = new THREE.DirectionalLight(0xffffff, 1.3); pSun.position.set(60, 120, 120); pScene.add(pSun);
const pCam = new THREE.PerspectiveCamera(34, 1, 1, 1000); pCam.position.set(0, 20, 200); pCam.lookAt(0, 0, 0);
const pShadow = new THREE.Mesh(new THREE.CircleGeometry(22, 32), new THREE.MeshBasicMaterial({ color: P.ink, transparent: true, opacity: 0.08 }));
pShadow.rotation.x = -Math.PI / 2; pShadow.position.y = -42; pScene.add(pShadow);
let previewObj = null;
const previewAv = makeAvatar({ ...draft, id: 'preview' }, 'preview');
function rebuildPreview() {
  if (previewObj) { pScene.remove(previewObj.root); disposeCharacter(previewObj.ch); }
  previewAv.avatar = normalizeSpec(draft.avatar); previewAv.color = previewAv.avatar.bodyColor;
  previewObj = buildAvatarObject(previewAv);
  previewObj.trail.forEach((m) => scene.remove(m));
  pScene.add(previewObj.root);
  pShadow.position.y = previewObj.ch.bottom - 4;
}

/* ---------- 꾸미기 폼 ---------- */
const CHIP_FIELDS = [['#f-style', 'style', OPTIONS.style], ['#f-body', 'body', OPTIONS.body], ['#f-species', 'species', SPECIES], ['#f-head', 'head', OPTIONS.head], ['#f-ears', 'ears', OPTIONS.ears], ['#f-eyes', 'eyes', OPTIONS.eyes], ['#f-mouth', 'mouth', OPTIONS.mouth], ['#f-top', 'top', OPTIONS.top], ['#f-hat', 'hat', OPTIONS.hat], ['#f-faceAcc', 'faceAcc', OPTIONS.faceAcc]];
const COLOR_FIELDS = [['#f-bodyColor', 'bodyColor'], ['#f-outfitColor', 'outfitColor'], ['#f-accentColor', 'accentColor']];
for (const [sel, key, items] of CHIP_FIELDS) {
  const el = $(sel);
  el.innerHTML = items.map((it) => `<button type="button" class="chip" data-v="${it.id}">${esc(it.label)}</button>`).join('');
  el.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { draft.avatar = { ...draft.avatar, [key]: c.dataset.v }; syncForm(); }));
}
$('#f-extras').innerHTML = OPTIONS.extras.map((it) => `<button type="button" class="chip" data-v="${it.id}">${esc(it.label)}</button>`).join('');
$('#f-extras').querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
  const set = new Set(draft.avatar.extras);
  if (set.has(c.dataset.v)) set.delete(c.dataset.v);
  else { if (set.size >= MAX_EXTRAS) { toast(`장식은 ${MAX_EXTRAS}개까지 고를 수 있어요`); return; } set.add(c.dataset.v); }
  draft.avatar = { ...draft.avatar, extras: [...set] }; syncForm();
}));
for (const [sel, key] of COLOR_FIELDS) {
  const el = $(sel);
  el.innerHTML = COLORS.map((c) => `<button type="button" class="swatch" data-v="${c}" style="background:${c}" aria-label="${c}"></button>`).join('') +
    `<label class="swatch picker" title="직접 고르기"><input type="color" aria-label="직접 고르기"></label>`;
  el.querySelectorAll('.swatch[data-v]').forEach((s) => s.addEventListener('click', () => { draft.avatar = { ...draft.avatar, [key]: s.dataset.v }; syncForm(); }));
  el.querySelector('input[type=color]').addEventListener('input', (e) => { draft.avatar = { ...draft.avatar, [key]: e.target.value }; syncForm(); });
}
// 탭
document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tab-btn').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('hidden', p.dataset.tab !== b.dataset.tab));
}));
function syncForm() {
  draft.avatar = normalizeSpec(draft.avatar);
  const s = draft.avatar;
  for (const [sel, key] of CHIP_FIELDS) $(sel).querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.v === s[key]));
  $('#f-extras').querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', s.extras.includes(c.dataset.v)));
  for (const [sel, key] of COLOR_FIELDS) {
    $(sel).querySelectorAll('.swatch[data-v]').forEach((w) => w.classList.toggle('on', w.dataset.v === s[key]));
    const custom = !COLORS.includes(s[key]); const pk = $(sel).querySelector('.picker');
    pk.classList.toggle('on', custom); pk.style.background = custom ? s[key] : ''; pk.querySelector('input').value = s[key];
  }
  $('#spec-json').value = JSON.stringify(s, null, 2);
  $('#entry-form').classList.toggle('has-image', !!s.image);
  $('#img-clear').classList.toggle('hidden', !s.image);
  if (s.image) { const t = $('#img-thumb'); if (t.src !== s.image.url) t.src = s.image.url; t.classList.remove('hidden'); $('#img-drop-text').classList.add('hidden'); }
  rebuildPreview();
}
$('#f-nick').value = draft.nickname; $('#f-status').value = draft.status;
syncForm();
$('#randomize').addEventListener('click', () => {
  draft.avatar = randomSpec();
  if (!$('#f-nick').value) $('#f-nick').value = pick(['하늘', '구슬', '파동', '별빛', '민트', '코코', '유영']) + Math.floor(rand(10, 99));
  syncForm(); previewAv.spawnAt = now();
});

/* ---------- JSON(API) 직접 편집 ---------- */
$('#spec-apply').addEventListener('click', () => {
  try { draft.avatar = normalizeSpec(JSON.parse($('#spec-json').value)); syncForm(); previewAv.spawnAt = now(); toast('JSON 스펙을 적용했어요'); }
  catch { toast('JSON 형식이 올바르지 않아요'); }
});
$('#spec-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#spec-json').value); toast('스펙 JSON을 복사했어요'); } catch { $('#spec-json').select(); }
});

/* ---------- 내 그림으로 아바타: 배경 제거 → 눈·입·목 자동 감지 → 움직이는 그림 ---------- */
let pendingBlob = null; // 아직 업로드 안 한 그림 (로그인/적용할 때 Storage에 올림)
const rigEditor = createRigEditor($('#rig-canvas'), (rig) => {
  if (!draft.avatar.image) return;
  draft.avatar = { ...draft.avatar, image: { ...draft.avatar.image, rig } };
  syncForm();
});
function setNote(text, warn) { const el = $('#img-note'); el.textContent = text; el.classList.toggle('warn', !!warn); }
async function showRig(open) {
  $('#rig-box').classList.toggle('hidden', !open);
  if (open && draft.avatar.image) await rigEditor.set(draft.avatar.image.url, draft.avatar.image.rig);
}
async function pickImage(file) {
  try {
    const img = await loadImageFile(file);
    setNote('그림을 다듬는 중…');
    const res = await makeStandee(img, { removeBg: $('#img-bg').checked });
    const rig = autoRig(await loadImg(res.dataUrl));
    pendingBlob = res.blob;
    draft.avatar = { ...draft.avatar, image: { url: res.dataUrl, w: res.w, h: res.h, rig } };
    const t = $('#img-thumb'); t.src = res.dataUrl; t.classList.remove('hidden'); $('#img-drop-text').classList.add('hidden');
    syncForm(); previewAv.spawnAt = now();
    await showRig(true);
    setNote(`✓ ${res.note}. ${rig.found === false ? '눈을 자동으로 못 찾았어요 — 아래에서 파란 원을 눈 위로 옮겨 주세요.' : '눈·입·목 위치를 찾았어요. 미리보기가 어색하면 아래에서 고쳐 주세요.'}`, rig.found === false || res.note.includes('복잡'));
  } catch (e) { setNote(e.message || '그림을 열 수 없어요', true); }
}
$('#img-file').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) pickImage(f); e.target.value = ''; });
const imgBox = $('#img-box');
imgBox.addEventListener('dragover', (e) => { e.preventDefault(); imgBox.classList.add('drag'); });
imgBox.addEventListener('dragleave', () => imgBox.classList.remove('drag'));
imgBox.addEventListener('drop', (e) => { e.preventDefault(); imgBox.classList.remove('drag'); const f = e.dataTransfer?.files?.[0]; if (f) pickImage(f); });
addEventListener('paste', (e) => {
  if ($('#entry').classList.contains('hidden')) return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
  if (item) { e.preventDefault(); pickImage(item.getAsFile()); }
});
$('#rig-auto').addEventListener('click', async () => {
  if (!draft.avatar.image) return;
  const rig = autoRig(await loadImg(draft.avatar.image.url));
  draft.avatar = { ...draft.avatar, image: { ...draft.avatar.image, rig } };
  syncForm(); await rigEditor.set(draft.avatar.image.url, rig);
  setNote(rig.found === false ? '눈을 자동으로 못 찾았어요 — 파란 원을 눈 위로 옮겨 주세요.' : '✓ 다시 찾았어요.', rig.found === false);
});
$('#img-clear').addEventListener('click', () => {
  draft.avatar = { ...draft.avatar, image: null }; pendingBlob = null;
  $('#img-thumb').classList.add('hidden'); $('#img-drop-text').classList.remove('hidden');
  syncForm(); showRig(false); setNote(''); $('#parts-box').open = true;
});

// 로그인/적용할 때: 아직 data URL 인 그림은 Storage에 올려 모두가 볼 수 있는 주소로 바꿈
async function finalizeImage(avatar) {
  const img = avatar.image;
  if (!img || !img.url.startsWith('data:') || !net.sb) return avatar;
  const blob = pendingBlob || await (await fetch(img.url)).blob();
  const path = `${myId.slice(0, 8)}-${Date.now().toString(36)}.png`;
  const { error } = await net.sb.storage.from('avatars').upload(path, blob, { contentType: 'image/png', upsert: false });
  if (error) throw error;
  pendingBlob = null;
  return { ...avatar, image: { ...img, url: net.sb.storage.from('avatars').getPublicUrl(path).data.publicUrl } };
}

(function previewLoop() {
  if (!$('#entry').classList.contains('hidden') && previewObj) {
    const t = now(); updateBlink(previewAv, t);
    const o = previewObj;
    o.lift.position.y = Math.sin(t / 520) * 4;
    const sc = 0.2 + 0.8 * (1 - Math.pow(1 - clamp((t - previewAv.spawnAt) / 600, 0, 1), 3)); o.lift.scale.setScalar(sc);
    o.yaw.rotation.y = o.ch.standee ? 0 : Math.sin(t / 1600) * 0.6;
    o.lean.rotation.z = Math.sin(t / 1400) * 0.06;
    if (o.face) o.face.material.map = faceTexture(previewAv.avatar.eyes, previewAv.avatar.mouth, t < previewAv.blinkUntil, previewAv.avatar.style, o.ch.iris);
    // 미리보기에서는 4초마다 1.5초씩 말하는 모습도 보여줌
    animateCharacter(o.ch, t, 0, { blink: t < previewAv.blinkUntil, talk: (t % 4000) < 1500 });
    pRenderer.render(pScene, pCam);
  }
  requestAnimationFrame(previewLoop);
})();

// 상단 미니 프로필 아이콘
function drawMiniAvatar() {
  $('#me-name').textContent = me.nickname; $('#me-status').textContent = me.status || '';
  if (me.avatar.image) {
    // 그림 아바타: 눈 높이 주변을 정사각형으로 잘라 아이콘으로
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => {
      const c = $('#mini-avatar').getContext('2d'); c.clearRect(0, 0, 72, 72);
      const rig = me.avatar.image.rig, eyeY = (rig.eyes[0][1] + rig.eyes[1][1]) / 2 * im.height;
      const side = Math.min(im.width, Math.max(rig.neck * im.height * 1.1, im.height * 0.2));
      const cx = (rig.eyes[0][0] + rig.eyes[1][0]) / 2 * im.width;
      c.drawImage(im, Math.max(0, Math.min(im.width - side, cx - side / 2)), Math.max(0, eyeY - side * 0.5), side, side, 0, 0, 72, 72);
    };
    im.src = me.avatar.image.url;
    return;
  }
  draft.avatar = me.avatar; rebuildPreview();
  previewObj.lift.scale.setScalar(1); previewObj.lift.position.y = 0; previewObj.yaw.rotation.y = 0; previewObj.lean.rotation.z = 0;
  if (previewObj.face) previewObj.face.material.map = faceTexture(me.avatar.eyes, me.avatar.mouth, false, me.avatar.style, previewObj.ch.iris);
  animateCharacter(previewObj.ch, 0, 0);
  // 체형과 상관없이 얼굴이 꽉 차도록 머리 쪽으로 카메라를 잠깐 옮겨 찍음
  const hd = previewObj.ch.head, saved = pCam.position.clone();
  pCam.position.set(0, hd.y + hd.r * 0.3, hd.r * 7); pCam.lookAt(0, hd.y + hd.r * 0.15, 0);
  pShadow.visible = false;
  pRenderer.render(pScene, pCam);
  const c = $('#mini-avatar').getContext('2d'); c.clearRect(0, 0, 72, 72);
  c.drawImage(pCanvas, 0, 0, pCanvas.width, pCanvas.height, 0, 0, 72, 72);
  pCam.position.copy(saved); pCam.lookAt(0, 0, 0); pShadow.visible = true;
}

let editing = false;
function openCustomize() {
  editing = true; closeHolo();
  draft.avatar = me.avatar;
  $('#f-nick').value = me.nickname; $('#f-status').value = me.status || '';
  syncForm();
  showRig(!!draft.avatar.image);
  $('#entry-sub').textContent = '아바타를 바꿔보세요. 변경 사항은 다른 접속자에게도 바로 보여요.';
  $('#entry-submit').textContent = '적용하기';
  $('#entry').classList.remove('hidden');
}
$('#entry').addEventListener('pointerdown', (e) => { if (e.target.id === 'entry' && editing) { $('#entry').classList.add('hidden'); editing = false; } });
let submitting = false;
$('#entry-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submitting) return;
  const nickname = $('#f-nick').value.trim();
  if (nickname.length < 2 || nickname.length > 12) { toast('닉네임은 2~12자로 정해주세요'); $('#f-nick').focus(); return; }
  const btn = $('#entry-submit'), label = btn.textContent;
  submitting = true; btn.disabled = true; btn.textContent = '그림 올리는 중…';
  let avatar;
  try { avatar = await finalizeImage(normalizeSpec(draft.avatar)); }
  catch (err) { console.warn('[MINI OZ] 그림 업로드 실패', err); toast('그림을 저장하지 못했어요. 잠시 후 다시 시도해 주세요'); submitting = false; btn.disabled = false; btn.textContent = label; return; }
  submitting = false; btn.disabled = false; btn.textContent = label;
  draft.nickname = nickname; draft.status = $('#f-status').value.trim().slice(0, 30); draft.avatar = avatar;
  profile = { nickname: draft.nickname, status: draft.status, avatar };
  store.set('minioz.profile', profile);
  $('#entry').classList.add('hidden');
  document.activeElement?.blur?.(); // 숨겨진 입력칸에 포커스가 남으면 WASD가 안 먹음
  if (editing && me) {
    Object.assign(me, pickProfile(profile)); me.spawnAt = now(); attachAvatar(me);
    net.send('profile', { profile: profileOf(me) });
    addRipple(me.x, me.y, P.cyan, 160, 1400, me.alt); drawMiniAvatar(); editing = false;
    return;
  }
  enterWorld();
});

function enterWorld() {
  const an = rand(0.3, Math.PI - 0.3);
  me = makeAvatar({ ...profile, id: myId, x: Math.cos(an) * 260, y: 300 + Math.sin(an) * 60, alt: 70 }, 'me');
  me.yaw = cam.yaw;
  entered = true;
  cam.dist = W < 700 ? 900 : 640; cam.pitch = 0.32;
  addRipple(me.x, me.y, P.cyan, 260, 1800, me.alt);
  sfx.play(520, 0.3);
  drawMiniAvatar();
  net.announce();
  if (net.mode === 'offline') toast('현재 혼자 유영 모드(오프라인 연습 공간)로 전환되었습니다');
  addLog({ sys: `${me.nickname}님, 미니 OZ에 입장했어요. Enter로 말풍선 채팅!` });
  const guide = bots.find((b) => b.kind === 'guide');
  if (guide && settings.npc) setTimeout(() => { say(guide, `${me.nickname}님, 미니 OZ에 오신 걸 환영해요!`); guide.lastTipAt = now(); }, 700);
  setTimeout(() => toast('드래그로 시점 회전 · 클릭/WASD 이동 · Space↑ Shift↓'), 1200);
  setTimeout(() => toast('탭을 하나 더 열면 실시간 멀티플레이를 확인할 수 있어요'), 4500);
}

/* ---------- 시작 ---------- */
resize();
net.init();
spawnBots();
requestAnimationFrame(frame);
setTimeout(() => $('#f-nick').focus(), 300);

// 디버깅용
window.oz = { step, get me() { return me; }, remotes, bots, cam, net, RING_OBJECTS, setPending: (i) => { pendingObj = RING_OBJECTS[i]; }, get holoKind() { return holoKind; } };
