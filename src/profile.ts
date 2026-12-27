import * as THREE from 'three';

/** 단면 꼭짓점: [반지름, 높이, 모서리 둥글림] */
export type Corner = [r: number, y: number, round?: number];

const GUARD = 0.02;
/** 긴 직선은 이 간격(mm)으로 나눈다. 꼭짓점마다 그늘(AO)을 넣기 위해서다. */
const MAX_SPAN = 0.6;

/**
 * 꺾인 선의 모서리를 둥글린다. 곡선 양끝 바로 바깥에 보조점을 하나씩 두어
 * 평평한 면의 음영이 모서리 때문에 번지지 않게 한다.
 */
export function roundPath(corners: Corner[]): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  const push = (p: THREE.Vector2) => {
    const last = out[out.length - 1];
    if (last) {
      const n = Math.ceil(last.distanceTo(p) / MAX_SPAN);
      for (let k = 1; k < n; k++) out.push(last.clone().lerp(p, k / n));
    }
    out.push(p);
  };
  corners.forEach(([r, y, round = 0], i) => {
    const p = new THREE.Vector2(r, y);
    if (!round || i === 0 || i === corners.length - 1) {
      push(p);
      return;
    }
    const before = new THREE.Vector2(corners[i - 1][0], corners[i - 1][1]).sub(p).normalize();
    const after = new THREE.Vector2(corners[i + 1][0], corners[i + 1][1]).sub(p).normalize();
    const a = p.clone().addScaledVector(before, round);
    const b = p.clone().addScaledVector(after, round);
    push(p.clone().addScaledVector(before, round + GUARD));
    new THREE.QuadraticBezierCurve(a, p, b).getPoints(10).forEach(push);
    push(p.clone().addScaledVector(after, round + GUARD));
  });
  return out;
}

const TIP_STEPS = 6;

/** 중심선에 두께를 주어 판금 단면을 만들고 끝을 둥글린다. 중심선은 축(r=0)에서 시작한다. */
export function shell(center: THREE.Vector2[], thickness: number): THREE.Vector2[] {
  const right: THREE.Vector2[] = [];
  const left: THREE.Vector2[] = [];
  const tip: THREE.Vector2[] = [];
  const last = center.length - 1;
  center.forEach((p, i) => {
    const d = center[Math.min(i + 1, last)].clone().sub(center[Math.max(i - 1, 0)]).normalize();
    const n = new THREE.Vector2(d.y, -d.x).multiplyScalar(thickness / 2);
    right.push(p.clone().add(n));
    left.unshift(p.clone().sub(n));
    if (i === last) {
      d.multiplyScalar(thickness / 2);
      for (let k = 1; k < TIP_STEPS; k++) {
        const a = (k / TIP_STEPS) * Math.PI;
        tip.push(p.clone().addScaledVector(n, Math.cos(a)).addScaledVector(d, Math.sin(a)));
      }
    }
  });
  return [...right, ...tip, ...left];
}

/** 단면의 한 점이 받는 주변광(0~1). t는 단면을 따라간 순서(0~1). */
export type Shade = (r: number, y: number, t: number) => number;

/** 단면을 회전시켜 입체를 만들고, 원점을 부품 중심 높이로 옮긴다. */
export function lathe(
  points: THREE.Vector2[], centerY: number, segments = 192, shade?: Shade,
): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry(points, segments);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const n = points.length;
  const colors = shade && new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    // 질감을 위에서 투영하되, 옆면에서는 높이만큼 바깥으로 펼쳐 늘어나지 않게 한다.
    const p = points[i % n];
    const angle = (Math.floor(i / n) / segments) * Math.PI * 2;
    const reach = p.x + Math.abs(p.y - points[0].y);
    uv.setXY(i, (reach * Math.sin(angle)) / 20 + 0.5, (reach * Math.cos(angle)) / 20 + 0.5);
    colors?.fill(shade!(p.x, p.y, (i % n) / (n - 1)), i * 3, i * 3 + 3);
  }
  if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.translate(0, -centerY, 0);
  return geo;
}

export function discProfile(radius: number, thickness: number, round = 0.06): THREE.Vector2[] {
  const h = thickness / 2;
  const r = Math.min(round, h * 0.8);
  return roundPath([[0, -h], [radius, -h, r], [radius, h, r], [0, h]]);
}

export function disc(radius: number, thickness: number, round?: number): THREE.BufferGeometry {
  return lathe(discProfile(radius, thickness, round), 0);
}
