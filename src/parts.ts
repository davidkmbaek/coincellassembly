import * as THREE from 'three';
import { disc, lathe, roundPath, shell, type Corner } from './profile';
import { LAYER, SPEC } from './spec';
import * as surface from './textures';

export type PartId =
  | 'can' | 'cathode' | 'separator' | 'gasket' | 'lithium' | 'spacer' | 'spring' | 'cap';

export interface Part {
  id: PartId;
  name: string;
  object: THREE.Group;
  radius: number;
  /** 조립됐을 때 부품 중심의 높이 */
  seatY: number;
  /** 작업대에 놓였을 때 부품 중심의 높이 */
  restY: number;
  /** 분해도에서 위로 띄우는 거리 */
  explodeY: number;
  /** 작업대에는 뒤집혀 놓여 있고, 옮기면서 뒤집는다 */
  flips?: boolean;
}

export interface PartSet {
  list: Part[];
  setCrimp(amount: number): void;
  setWetness(amount: number): void;
}

const CRIMP_SAMPLES = 18;
const { smoothstep } = THREE.MathUtils;

/** 펴진 형상에 크림핑된 형상을 모프 타깃으로 붙인다. 두 단면의 점 개수가 같아야 한다. */
function withCrimp(make: (crimped: boolean) => THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = make(false);
  const bent = make(true);
  geo.morphAttributes.position = [bent.attributes.position];
  geo.morphAttributes.normal = [bent.attributes.normal];
  return geo;
}

/** 크림핑 구간의 한 점. offset은 말림 중심에서의 거리, s는 0(시작)~1(끝). */
function crimpPoint(offset: number, top: number, s: number, crimped: boolean): THREE.Vector2 {
  const { startY, centerRadius, angleDeg } = SPEC.crimp;
  if (!crimped) return new THREE.Vector2(centerRadius + offset, startY + (top - startY) * s);
  const a = THREE.MathUtils.degToRad(angleDeg) * s;
  return new THREE.Vector2(centerRadius + offset * Math.cos(a), startY + offset * Math.sin(a));
}

function canGeometry(centerY: number) {
  const t = SPEC.shellThickness;
  const r = SPEC.can.radius - t / 2;
  return withCrimp((crimped) => {
    const line = roundPath([[0, t / 2], [r, t / 2, 0.4], [r, SPEC.crimp.startY]]);
    for (let i = 1; i <= CRIMP_SAMPLES; i++) {
      line.push(crimpPoint(r - SPEC.crimp.centerRadius, SPEC.can.wallTop, i / CRIMP_SAMPLES, crimped));
    }
    // 안쪽 면(단면의 뒤쪽 절반)은 벽과 바닥이 만나는 구석일수록 어둡다.
    return lathe(shell(line, t), centerY, 192, (radius, y, k) => {
      if (k < 0.5) return 0.6 + 0.4 * smoothstep(y, 0, 1.6);
      return radius < r - 0.45
        ? 0.5 + 0.5 * smoothstep(r - radius, 0.2, 4)
        : 0.45 + 0.55 * smoothstep(y, 0.2, SPEC.can.wallTop);
    });
  });
}

function gasketGeometry(centerY: number) {
  const g = SPEC.gasket;
  const y0 = LAYER.gasket;
  const y1 = y0 + g.lip;
  const mid = (g.innerRadius + g.outerRadius) / 2;
  const inner = g.outerRadius - g.wall;
  return withCrimp((crimped) => {
    const arc = (radius: number): Corner[] =>
      Array.from({ length: CRIMP_SAMPLES + 1 }, (_, i) => {
        const p = crimpPoint(radius - SPEC.crimp.centerRadius, g.wallTop, i / CRIMP_SAMPLES, crimped);
        return [p.x, p.y];
      });
    return lathe(
      roundPath([
        [mid, y0],
        [g.outerRadius, y0, 0.1],
        ...arc(g.outerRadius),
        ...arc(inner).reverse(),
        [inner, y1, 0.08],
        [g.innerRadius, y1, 0.08],
        [g.innerRadius, y0, 0.08],
        [mid, y0],
      ]),
      centerY,
    );
  });
}

function capGeometry(centerY: number) {
  const t = SPEC.shellThickness;
  const { flangeRadius, topRadius, shoulderY } = SPEC.cap;
  const y = shoulderY - t / 2;
  const line = roundPath([
    [0, SPEC.cellHeight - t / 2],
    [topRadius - t / 2, SPEC.cellHeight - t / 2, 0.35],
    [topRadius - t / 2, y, 0.24],
    [flangeRadius - t / 2, y, 0.24],
    [flangeRadius - t / 2, LAYER.capRim],
  ]);
  return lathe(shell(line, t), centerY, 192, (radius, h, k) => {
    if (k > 0.5) return 1;
    return radius < topRadius - 0.6
      ? 0.55 + 0.45 * smoothstep(topRadius - radius, 0.3, 4)
      : 0.45 + 0.55 * smoothstep(SPEC.cellHeight - h, 0.2, SPEC.cellHeight - LAYER.capRim);
  });
}

function springGeometry() {
  const { innerRadius: a, outerRadius: b, thickness, waves } = SPEC.spring;
  const h = thickness / 2;
  const amplitude = (LAYER.springTop - LAYER.spring - thickness) / 2;
  const mid = (a + b) / 2;
  const geo = lathe(
    roundPath([[mid, -h], [b, -h, 0.05], [b, h, 0.05], [a, h, 0.05], [a, -h, 0.05], [mid, -h]]),
    0,
    360,
  );
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const angle = Math.atan2(pos.getX(i), pos.getZ(i));
    pos.setY(i, pos.getY(i) + amplitude * Math.cos(waves * angle));
  }
  geo.computeVertexNormals();
  return geo;
}

/** 손으로 따낸 듯 가장자리가 미세하게 고르지 않은 분리막 */
function separatorGeometry() {
  const { radius, thickness } = SPEC.separator;
  const geo = disc(radius, thickness, 0.12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const edge = smoothstep(Math.hypot(x, z), radius - 1, radius);
    const a = Math.atan2(x, z);
    const k = 1 - 0.0035 * edge * (1 + Math.sin(a * 5 + 1) * 0.5 + Math.sin(a * 17) * 0.3 + Math.sin(a * 41 + 2) * 0.2);
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
  }
  return geo;
}

export function createParts(): PartSet {
  const relief = (v: number) => new THREE.Vector2(v, v);
  const polished = surface.polishedSteel();
  const steel = new THREE.MeshStandardMaterial({
    color: 0xd2d2d1, metalness: 1, roughness: 0.2, ...polished, normalScale: relief(0.5), vertexColors: true,
  });
  const springSteel = new THREE.MeshStandardMaterial({
    color: 0xc6c7ca, metalness: 1, roughness: 0.2, ...polished, normalScale: relief(0.4),
  });
  const spacerSteel = new THREE.MeshStandardMaterial({
    color: 0xa6a7a5, metalness: 1, roughness: 0.46, ...surface.grainySteel(), normalScale: relief(0.3),
  });
  const lithium = new THREE.MeshStandardMaterial({
    color: 0xd3d2d4, metalness: 1, roughness: 0.5, ...surface.rolledLithium(), normalScale: relief(0.45),
  });
  const foil = new THREE.MeshStandardMaterial({ color: 0xd6d8da, metalness: 1, roughness: 0.35 });
  const coating = new THREE.MeshStandardMaterial({
    color: 0x17181a, roughness: 0.8, ...surface.electrodeCoating(), normalScale: relief(0.5),
  });
  const separator = new THREE.MeshPhysicalMaterial({
    color: 0xdfe0dd, roughness: 1, ...surface.glassFiber(), normalScale: relief(0.9),
  });
  // 투명한 폴리프로필렌. 뒤에 있는 것이 굴절되어 비친다.
  const plastic = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.1, transmission: 0.94, ior: 1.49, thickness: 0.5,
    attenuationColor: 0xdfeaec, attenuationDistance: 3, side: THREE.DoubleSide,
  });

  const canCenter = SPEC.can.wallTop / 2;
  const can = new THREE.Mesh(canGeometry(canCenter), steel);
  const gasketCenter = (LAYER.gasket + SPEC.gasket.wallTop) / 2;
  const gasket = new THREE.Mesh(gasketGeometry(gasketCenter), plastic);
  const capCenter = (LAYER.capRim + SPEC.cellHeight) / 2;

  const { foil: foilT, coating: coatT, radius: cathodeR } = SPEC.cathode;
  const foilMesh = new THREE.Mesh(disc(cathodeR, foilT), foil);
  foilMesh.position.y = -coatT / 2;
  const coatMesh = new THREE.Mesh(disc(cathodeR, coatT), coating);
  coatMesh.position.y = foilT / 2;

  const make = (
    id: PartId, name: string, radius: number, bottom: number, top: number,
    explodeY: number, meshes: THREE.Mesh[], flips = false,
  ): Part => {
    const object = new THREE.Group();
    for (const m of meshes) {
      m.castShadow = id !== 'gasket';
      m.receiveShadow = true;
      object.add(m);
    }
    return { id, name, object, radius, explodeY, flips, seatY: (bottom + top) / 2, restY: (top - bottom) / 2 };
  };
  const stacked = (y: number, t: number): [number, number] => [y, y + t];

  const list: Part[] = [
    make('can', '양극 캔', SPEC.can.radius, 0, SPEC.can.wallTop, 0, [can]),
    make('cathode', '양극', cathodeR, ...stacked(LAYER.cathode, foilT + coatT), 5, [foilMesh, coatMesh]),
    make('separator', '분리막', SPEC.separator.radius, ...stacked(LAYER.separator, SPEC.separator.thickness), 10.5,
      [new THREE.Mesh(separatorGeometry(), separator)]),
    make('gasket', '가스켓', SPEC.gasket.outerRadius, LAYER.gasket, SPEC.gasket.wallTop, 14, [gasket]),
    make('lithium', '리튬 음극', SPEC.lithium.radius, ...stacked(LAYER.lithium, SPEC.lithium.thickness), 19,
      [new THREE.Mesh(disc(SPEC.lithium.radius, SPEC.lithium.thickness), lithium)]),
    make('spacer', '스페이서', SPEC.spacer.radius, ...stacked(LAYER.spacer, SPEC.spacer.thickness), 22.5,
      [new THREE.Mesh(disc(SPEC.spacer.radius, SPEC.spacer.thickness), spacerSteel)]),
    make('spring', '웨이브 스프링', SPEC.spring.outerRadius, LAYER.spring, LAYER.springTop, 26,
      [new THREE.Mesh(springGeometry(), springSteel)]),
    make('cap', '음극 캡', SPEC.cap.flangeRadius, LAYER.capRim, SPEC.cellHeight, 31,
      [new THREE.Mesh(capGeometry(capCenter), steel)], true),
  ];

  const dry = separator.color.clone();
  const wet = new THREE.Color(0xa3b0b2);
  return {
    list,
    setCrimp(amount) {
      can.morphTargetInfluences![0] = amount;
      gasket.morphTargetInfluences![0] = amount;
    },
    setWetness(amount) {
      separator.color.lerpColors(dry, wet, amount);
      separator.roughness = 1 - 0.55 * amount;
      separator.clearcoat = 0.6 * amount;
      separator.clearcoatRoughness = 0.25;
      separator.normalScale.setScalar(0.9 - 0.5 * amount);
    },
  };
}
