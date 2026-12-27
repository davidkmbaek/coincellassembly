import * as THREE from 'three';

/** 표면 질감을 코드로 만든다. 모든 높이맵은 SIZE×SIZE이고 한 장이 20 mm를 덮는다. */
const SIZE = 1024;

let seed = 7;
/** 새로고침해도 같은 무늬가 나오도록 고정된 난수를 쓴다. */
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 이어 붙일 수 있는 부드러운 잡음을 height에 더한다. fx, fy는 한 장에 들어가는 칸 수. */
function addNoise(height: Float32Array, fx: number, fy: number, amount: number) {
  const lattice = Float32Array.from({ length: fx * fy }, () => random() * 2 - 1);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const left = new Uint16Array(SIZE);
  const right = new Uint16Array(SIZE);
  const blend = new Float32Array(SIZE);
  for (let x = 0; x < SIZE; x++) {
    const gx = (x / SIZE) * fx;
    left[x] = Math.floor(gx);
    right[x] = (left[x] + 1) % fx;
    blend[x] = ease(gx - left[x]);
  }
  for (let y = 0; y < SIZE; y++) {
    const gy = (y / SIZE) * fy;
    const y0 = Math.floor(gy);
    const ty = ease(gy - y0);
    const row0 = y0 * fx;
    const row1 = ((y0 + 1) % fy) * fx;
    for (let x = 0; x < SIZE; x++) {
      const x0 = left[x];
      const x1 = right[x];
      const tx = blend[x];
      const a = lattice[row0 + x0] + (lattice[row0 + x1] - lattice[row0 + x0]) * tx;
      const b = lattice[row1 + x0] + (lattice[row1 + x1] - lattice[row1 + x0]) * tx;
      height[y * SIZE + x] += (a + (b - a) * ty) * amount;
    }
  }
}

/** 가는 선(섬유, 긁힘)을 그려 height에 더한다. */
function addLines(
  height: Float32Array, count: number, length: [number, number], width: [number, number],
  amount: number, bend = 0,
) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = random() * SIZE;
    const y = random() * SIZE;
    const a = random() * Math.PI * 2;
    const l = length[0] + random() * (length[1] - length[0]);
    const dx = Math.cos(a) * l;
    const dy = Math.sin(a) * l;
    const k = (random() - 0.5) * bend;
    ctx.strokeStyle = `rgba(255,255,255,${0.15 + random() * 0.5})`;
    ctx.lineWidth = width[0] + random() * (width[1] - width[0]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dx / 2 - dy * k, y + dy / 2 + dx * k, x + dx, y + dy);
    ctx.stroke();
  }
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  for (let i = 0; i < height.length; i++) height[i] += (data[i * 4] / 255) * amount;
}

function texture(data: Uint8Array) {
  const tex = new THREE.DataTexture(data, SIZE, SIZE);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** 높이맵의 기울기를 노멀맵으로 바꾼다. */
function normalMap(h: Float32Array) {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const wrap = SIZE - 1;
  for (let y = 0, o = 0; y < SIZE; y++) {
    const row = y * SIZE;
    const below = ((y + 1) & wrap) * SIZE;
    const above = ((y - 1) & wrap) * SIZE;
    for (let x = 0; x < SIZE; x++, o += 4) {
      const dx = h[row + ((x + 1) & wrap)] - h[row + ((x - 1) & wrap)];
      const dy = h[below + x] - h[above + x];
      const k = 127.5 / Math.sqrt(dx * dx + dy * dy + 1);
      data[o] = 127.5 - dx * k;
      data[o + 1] = 127.5 - dy * k;
      data[o + 2] = 127.5 + k;
      data[o + 3] = 255;
    }
  }
  return texture(data);
}

/** 재질의 roughness에 곱해지는 맵. 1을 넘을 수 없으므로 어두운 쪽으로만 변한다. */
function roughnessMap(h: Float32Array, base: number, amount: number) {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < h.length; i++) {
    data.fill(255 * Math.min(1, Math.max(0, base + h[i] * amount)), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  return texture(data);
}

const heights = () => new Float32Array(SIZE * SIZE);

/** 프레스로 찍은 스테인리스: 거의 거울이지만 아주 약하게 울고 잔 긁힘이 있다. */
export function polishedSteel() {
  const h = heights();
  addNoise(h, 9, 9, 0.35);
  addNoise(h, 23, 23, 0.06);
  addLines(h, 90, [20, 160], [0.6, 1.1], 0.05, 0.2);
  const r = heights();
  addNoise(r, 6, 6, 0.5);
  addNoise(r, 40, 40, 0.3);
  addLines(r, 160, [20, 200], [0.6, 1.4], 0.9, 0.2);
  return { normalMap: normalMap(h), roughnessMap: roughnessMap(r, 0.7, 0.25) };
}

/** 사진의 스페이서: 고운 알갱이 요철 위에 밝은 긁힘 */
export function grainySteel() {
  const h = heights();
  addNoise(h, 90, 90, 0.2);
  addNoise(h, 171, 171, 0.45);
  addNoise(h, 341, 341, 0.45);
  addLines(h, 70, [10, 120], [0.8, 1.8], -0.5, 0.15);
  return { normalMap: normalMap(h), roughnessMap: roughnessMap(h, 0.82, 0.16) };
}

/** 유리섬유 분리막: 섬유가 엉켜 뭉친 솜 같은 표면 */
export function glassFiber() {
  const h = heights();
  addNoise(h, 28, 28, 0.9);
  addNoise(h, 60, 60, 0.7);
  addNoise(h, 128, 128, 0.35);
  addLines(h, 9000, [20, 90], [0.8, 2], 0.75, 0.7);
  return { normalMap: normalMap(h) };
}

/** 압연한 금속 박 (음극): 한 방향의 결과 무른 표면의 얼룩 */
export function rolledMetal() {
  const h = heights();
  addNoise(h, 5, 256, 0.16);
  addNoise(h, 9, 128, 0.2);
  addNoise(h, 40, 40, 0.3);
  addNoise(h, 128, 128, 0.12);
  const r = heights();
  addNoise(r, 5, 5, 0.4);
  addNoise(r, 13, 90, 0.4);
  addNoise(r, 60, 60, 0.3);
  return { normalMap: normalMap(h), roughnessMap: roughnessMap(r, 0.86, 0.1) };
}

/** 전극 코팅: 미세한 입자 */
export function electrodeCoating() {
  const h = heights();
  addNoise(h, 128, 128, 0.2);
  addNoise(h, 256, 256, 0.3);
  return { normalMap: normalMap(h) };
}

/** 작업대 매트 */
export function benchMat() {
  const h = heights();
  addNoise(h, 64, 64, 0.35);
  addNoise(h, 128, 128, 0.35);
  return { normalMap: normalMap(h) };
}
