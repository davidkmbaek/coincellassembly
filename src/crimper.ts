import * as THREE from 'three';
import { roundPath } from './profile';
import { sectionGeometry } from './section';
import { SPEC } from './spec';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** 아래 금형의 바닥 두께. 셀은 이 높이에 얹혀 눌린다. */
const SEAT = 3;
const PARKED = 60;

/** 셀이 보이도록 뒤쪽 절반만 남긴 금형 */
function halfDie(points: THREE.Vector2[], steel: THREE.Material, face: THREE.Material) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.LatheGeometry(points, 96, Math.PI / 2, Math.PI), steel);
  const cut = new THREE.Mesh(sectionGeometry(points), face);
  for (const m of [body, cut]) {
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  group.position.z = -0.02;
  return group;
}

export class Crimper {
  readonly object = new THREE.Group();
  private readonly lower: THREE.Group;
  private readonly upper: THREE.Group;

  constructor() {
    const steel = new THREE.MeshStandardMaterial({ color: 0x9a9fa6, metalness: 1, roughness: 0.32 });
    const face = new THREE.MeshStandardMaterial({ color: 0x3c4c7a, roughness: 0.7 });
    const r = SPEC.can.radius;
    this.lower = halfDie(
      roundPath([
        [0, 0], [16, 0, 0.4], [16, SEAT + 1.1, 0.4], [r + 0.06, SEAT + 1.1, 0.1], [r + 0.06, SEAT, 0.1], [0, SEAT],
      ]),
      steel, face,
    );

    // 위 금형의 안쪽 홈은 말린 뒤의 케이스 바깥면과 같은 모양이다.
    const { startY, centerRadius, angleDeg } = SPEC.crimp;
    const groove = r - centerRadius + 0.03;
    const arc = Array.from({ length: 13 }, (_, i): [number, number] => {
      const a = THREE.MathUtils.degToRad(Math.min(angleDeg, 90)) * (1 - i / 12);
      return [centerRadius + groove * Math.cos(a), startY + groove * Math.sin(a)];
    });
    const roof = SPEC.cellHeight + 0.06;
    this.upper = halfDie(
      roundPath([
        [0, roof], [8.8, roof, 0.1], [8.8, arc[0][1], 0.05], ...arc,
        [r + 0.03, 1.3, 0.05], [14, 1.3, 0.4], [14, 8, 0.5], [6, 8, 0.3], [6, 40], [0, 40],
      ]),
      steel, face,
    );
    this.object.add(this.lower, this.upper);
    this.object.visible = false;
  }

  /**
   * p(0~1)에 맞춰 금형을 움직이고, 셀을 들어 올릴 높이와 크림핑 정도를 돌려준다.
   * 셀 들기 → 아래 금형 → 내려놓기 → 누르기 → 역순으로 빠지기
   */
  pose(p: number) {
    this.object.visible = p > 0 && p < 1;
    const lift = p < 0.5
      ? lerp(8 * smoothstep(p, 0, 0.1), SEAT, smoothstep(p, 0.2, 0.28))
      : lerp(lerp(SEAT, 8, smoothstep(p, 0.8, 0.86)), 0, smoothstep(p, 0.92, 1));
    const under = smoothstep(p, 0.04, 0.2) * (1 - smoothstep(p, 0.85, 0.96));
    this.lower.position.x = lerp(PARKED, 0, under);

    let gap: number; // 다 눌린 위치에서 위 금형까지의 거리
    if (p < 0.4) gap = lerp(PARKED, 2, smoothstep(p, 0.16, 0.4));
    else if (p < 0.64) gap = lerp(2, 0, clamp((p - 0.4) / 0.2, 0, 1));
    else gap = lerp(0, PARKED, smoothstep(p, 0.66, 0.84));
    this.upper.position.y = SEAT + gap;

    const crimp = p >= 0.6 ? 1 : 1 - smoothstep(gap, 0, 1.45);
    return { lift, crimp };
  }
}
