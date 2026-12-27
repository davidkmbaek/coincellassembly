import * as THREE from 'three';

/** 단면 꼭짓점: [반지름, 높이, 모서리 둥글림] */
export type Corner = [r: number, y: number, round?: number];

const GUARD = 0.02;

/**
 * 꺾인 선의 모서리를 둥글린다. 곡선 양끝 바로 바깥에 보조점을 하나씩 두어
 * 평평한 면의 음영이 모서리 때문에 번지지 않게 한다.
 */
export function roundPath(corners: Corner[]): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  corners.forEach(([r, y, round = 0], i) => {
    const p = new THREE.Vector2(r, y);
    if (!round || i === 0 || i === corners.length - 1) {
      out.push(p);
      return;
    }
    const before = new THREE.Vector2(corners[i - 1][0], corners[i - 1][1]).sub(p).normalize();
    const after = new THREE.Vector2(corners[i + 1][0], corners[i + 1][1]).sub(p).normalize();
    const a = p.clone().addScaledVector(before, round);
    const b = p.clone().addScaledVector(after, round);
    out.push(p.clone().addScaledVector(before, round + GUARD));
    out.push(...new THREE.QuadraticBezierCurve(a, p, b).getPoints(6));
    out.push(p.clone().addScaledVector(after, round + GUARD));
  });
  return out;
}

/** 중심선에 두께를 주어 판금 단면을 만든다. 중심선은 축(r=0)에서 시작한다. */
export function shell(center: THREE.Vector2[], thickness: number): THREE.Vector2[] {
  const right: THREE.Vector2[] = [];
  const left: THREE.Vector2[] = [];
  center.forEach((p, i) => {
    const d = center[Math.min(i + 1, center.length - 1)]
      .clone()
      .sub(center[Math.max(i - 1, 0)])
      .normalize();
    const n = new THREE.Vector2(d.y, -d.x).multiplyScalar(thickness / 2);
    right.push(p.clone().add(n));
    left.unshift(p.clone().sub(n));
  });
  return [...right, ...left];
}

/** 단면을 회전시켜 입체를 만들고, 원점을 부품 중심 높이로 옮긴다. */
export function lathe(points: THREE.Vector2[], centerY: number, segments = 128): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry(points, segments);
  geo.translate(0, -centerY, 0);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  // 원판에 질감이 방사형으로 늘어나지 않도록 위에서 투영한다.
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 20 + 0.5, pos.getZ(i) / 20 + 0.5);
  return geo;
}

export function disc(radius: number, thickness: number): THREE.BufferGeometry {
  const h = thickness / 2;
  const round = Math.min(0.06, h * 0.7);
  return lathe(roundPath([[0, -h], [radius, -h, round], [radius, h, round], [0, h]]), 0);
}
