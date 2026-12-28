import * as THREE from 'three';
import { disc, discProfile, lathe, roundPath, shell, type Corner, type Shade } from './profile';
import { SectionFace } from './section';
import { LAYER, SPEC } from './spec';
import * as surface from './textures';

export type PartId =
  | 'can' | 'cathode' | 'separator' | 'gasket' | 'anode' | 'spacer' | 'spring' | 'cap';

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
  /** 단면 보기에서 이름표 안내선이 가리킬 곳: [반지름, 조립된 셀에서의 높이] */
  pointer: [number, number];
  /** 부품을 자르는 평면. 이 평면보다 앞쪽(+z)은 그리지 않는다. */
  cutPlane: THREE.Plane;
  faces: SectionFace[];
}

/** 분리막에 떨어진 방울 하나가 적신 원: x, z, 반지름 */
export type WetSpot = THREE.Vector3;
export const DROP_COUNT = 5;

export interface PartSet {
  list: Part[];
  setCrimp(amount: number): void;
  /** amount는 전체가 젖은 정도(0~1) */
  setWetness(spots: WetSpot[], amount: number): void;
}

const CRIMP_SAMPLES = 18;
const { smoothstep } = THREE.MathUtils;

/** 펴진 형상에 크림핑된 형상을 모프 타깃으로 붙인다. 두 단면의 점 개수가 같아야 한다. */
function withCrimp(
  profile: (crimped: boolean) => THREE.Vector2[], centerY: number, shade?: Shade,
): THREE.BufferGeometry {
  const geo = lathe(profile(false), centerY, 192, shade);
  const bent = lathe(profile(true), centerY);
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

const canWall = SPEC.can.radius - SPEC.shellThickness / 2;

function canProfile(crimped: boolean) {
  const t = SPEC.shellThickness;
  const line = roundPath([[0, t / 2], [canWall, t / 2, 0.4], [canWall, SPEC.crimp.startY]]);
  for (let i = 1; i <= CRIMP_SAMPLES; i++) {
    line.push(crimpPoint(canWall - SPEC.crimp.centerRadius, SPEC.can.wallTop, i / CRIMP_SAMPLES, crimped));
  }
  return shell(line, t);
}

/** 안쪽 면(단면의 뒤쪽 절반)은 벽과 바닥이 만나는 구석일수록 어둡다. */
const canShade: Shade = (radius, y, k) => {
  if (k < 0.5) return 0.6 + 0.4 * smoothstep(y, 0, 1.6);
  return radius < canWall - 0.45
    ? 0.5 + 0.5 * smoothstep(canWall - radius, 0.2, 4)
    : 0.45 + 0.55 * smoothstep(y, 0.2, SPEC.can.wallTop);
};

function gasketProfile(crimped: boolean) {
  const g = SPEC.gasket;
  const y0 = LAYER.gasket;
  const y1 = y0 + g.lip;
  const innerTop = y0 + (g.wallTop - y0) * g.innerRatio;
  const mid = (g.innerRadius + g.outerRadius) / 2;
  const inner = g.outerRadius - g.wall;
  const arc = (radius: number): Corner[] =>
    Array.from({ length: CRIMP_SAMPLES + 1 }, (_, i) => {
      const p = crimpPoint(radius - SPEC.crimp.centerRadius, g.wallTop, i / CRIMP_SAMPLES, crimped);
      return [p.x, p.y];
    });
  return roundPath([
    [mid, y0],
    [g.outerRadius, y0, 0.1],
    ...arc(g.outerRadius),
    ...arc(inner).reverse(),
    [inner, y1, 0.08],
    [g.innerRadius + g.innerWall, y1, 0.08],
    [g.innerRadius + g.innerWall, innerTop, 0.12],
    [g.innerRadius, innerTop, 0.12],
    [g.innerRadius, y0, 0.08],
    [mid, y0],
  ]);
}

function capProfile() {
  const t = SPEC.shellThickness;
  const { flangeRadius, topRadius, shoulderY } = SPEC.cap;
  const y = shoulderY - t / 2;
  const line = roundPath([
    [0, SPEC.cellHeight - t / 2],
    [topRadius - t / 2, SPEC.cellHeight - t / 2, 0.35],
    [topRadius - t / 2, y, 0.24],
    [flangeRadius - t / 2, y, 0.24],
    // 끝을 둥글리면 두께의 절반만큼 길어지므로 그만큼 짧게 끝낸다.
    [flangeRadius - t / 2, LAYER.capRim + t / 2],
  ]);
  return shell(line, t);
}

const capShade: Shade = (radius, h, k) => {
  if (k > 0.5) return 1;
  const { topRadius } = SPEC.cap;
  return radius < topRadius - 0.6
    ? 0.55 + 0.45 * smoothstep(topRadius - radius, 0.3, 4)
    : 0.45 + 0.55 * smoothstep(SPEC.cellHeight - h, 0.2, SPEC.cellHeight - LAYER.capRim);
};

function springProfile() {
  const { innerRadius: a, outerRadius: b, thickness } = SPEC.spring;
  const h = thickness / 2;
  const mid = (a + b) / 2;
  return roundPath([[mid, -h], [b, -h, 0.05], [b, h, 0.05], [a, h, 0.05], [a, -h, 0.05], [mid, -h]]);
}

function springGeometry() {
  const { thickness, waves } = SPEC.spring;
  const amplitude = (LAYER.springTop - LAYER.spring - thickness) / 2;
  const geo = lathe(springProfile(), 0, 360);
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
  const anode = new THREE.MeshStandardMaterial({
    color: 0xd3d2d4, metalness: 1, roughness: 0.5, ...surface.rolledMetal(), normalScale: relief(0.45),
  });
  const foil = new THREE.MeshStandardMaterial({ color: 0xd6d8da, metalness: 1, roughness: 0.35 });
  const coating = new THREE.MeshStandardMaterial({
    color: 0x17181a, roughness: 0.8, ...surface.electrodeCoating(), normalScale: relief(0.5),
  });
  const separator = new THREE.MeshPhysicalMaterial({
    color: 0xdfe0dd, roughness: 1, ...surface.glassFiber(), normalScale: relief(0.9),
    clearcoat: 0.7, clearcoatRoughness: 0.22, // 젖은 곳에만 나타난다
  });
  const wetSpots = { value: Array.from({ length: DROP_COUNT }, () => new THREE.Vector3()) };
  separator.onBeforeCompile = (shader) => {
    shader.uniforms.wetSpots = wetSpots;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDisc;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDisc = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vDisc;
        uniform vec3 wetSpots[${DROP_COUNT}];
        float wetAt(vec2 p) {
          // 섬유를 따라 스며드는 듯 고르지 않은 경계
          float ragged = sin(p.x * 3.1 + sin(p.y * 2.3) * 1.7) * 0.16 + sin(p.y * 5.3 + p.x * 4.1) * 0.07
            + sin(p.x * 13.0 + sin(p.y * 11.0) * 2.0) * 0.025;
          float wet = 0.0;
          for (int i = 0; i < ${DROP_COUNT}; i++) {
            float r = wetSpots[i].z;
            wet = max(wet, step(0.001, r) * (1.0 - smoothstep(r - 0.9, r, distance(p, wetSpots[i].xy) + ragged)));
          }
          return wet;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wet = wetAt(vDisc);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.58, 0.61), wet);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.42, wet);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, wet * 0.6));`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoat *= wet;`);
  };
  // 투명한 폴리프로필렌. 뒤에 있는 것이 굴절되어 비친다.
  const plastic = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.1, transmission: 0.94, ior: 1.49, thickness: 0.5,
    attenuationColor: 0xdfeaec, attenuationDistance: 3, side: THREE.DoubleSide,
  });

  const canCenter = SPEC.can.wallTop / 2;
  const can = new THREE.Mesh(withCrimp(canProfile, canCenter, canShade), steel);
  const gasketCenter = (LAYER.gasket + SPEC.gasket.wallTop) / 2;
  const gasket = new THREE.Mesh(withCrimp(gasketProfile, gasketCenter), plastic);
  const capCenter = (LAYER.capRim + SPEC.cellHeight) / 2;

  const { foil: foilT, coating: coatT, radius: cathodeR } = SPEC.cathode;
  const foilMesh = new THREE.Mesh(disc(cathodeR, foilT), foil);
  foilMesh.position.y = -coatT / 2;
  const coatMesh = new THREE.Mesh(disc(cathodeR, coatT), coating);
  coatMesh.position.y = foilT / 2;

  const make = (
    id: PartId, name: string, radius: number, bottom: number, top: number,
    explodeY: number, pointer: [number, number], meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[],
    faces: SectionFace[], flips = false,
  ): Part => {
    const object = new THREE.Group();
    const cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e4);
    for (const m of meshes) {
      m.material.clippingPlanes = [cutPlane];
      m.material.clipShadows = true;
      m.material.shadowSide = THREE.BackSide;
      m.castShadow = id !== 'gasket';
      m.receiveShadow = true;
      object.add(m);
    }
    for (const f of faces) object.add(f.mesh);
    return {
      id, name, object, radius, explodeY, flips, pointer, cutPlane, faces,
      seatY: (bottom + top) / 2, restY: (top - bottom) / 2,
    };
  };
  const stacked = (y: number, t: number): [number, number] => [y, y + t];

  const { separator: sep, anode: li, spacer: sp } = SPEC;
  const face = {
    can: new SectionFace(0xc6ccd2, canProfile(false), canCenter, canProfile(true)),
    foil: new SectionFace(0xd8dadc, discProfile(cathodeR, foilT), 0),
    coating: new SectionFace(0x1f2023, discProfile(cathodeR, coatT), 0),
    separator: new SectionFace(0xeceeea, discProfile(sep.radius * 0.996, sep.thickness, 0.12), 0),
    gasket: new SectionFace(0x5fa3b5, gasketProfile(false), gasketCenter, gasketProfile(true)),
    anode: new SectionFace(0xd9cfae, discProfile(li.radius, li.thickness), 0),
    spacer: new SectionFace(0x868c93, discProfile(sp.radius, sp.thickness), 0),
    // 자르는 평면에서는 물결의 높이가 양쪽 모두 0이라 단면을 옮길 필요가 없다.
    spring: new SectionFace(0x6f7fa8, springProfile(), 0),
    cap: new SectionFace(0xc6ccd2, capProfile(), capCenter),
  };
  face.foil.mesh.position.y = foilMesh.position.y;
  face.coating.mesh.position.y = coatMesh.position.y;

  const list: Part[] = [
    make('can', '양극 케이스', SPEC.can.radius, 0, SPEC.can.wallTop, 0, [8.6, 0.12], [can], [face.can]),
    make('cathode', '양극', cathodeR, ...stacked(LAYER.cathode, foilT + coatT), 5, [6.7, 0.31],
      [foilMesh, coatMesh], [face.foil, face.coating]),
    make('separator', '분리막', sep.radius, ...stacked(LAYER.separator, sep.thickness), 10.5, [8.9, 0.5],
      [new THREE.Mesh(separatorGeometry(), separator)], [face.separator]),
    make('gasket', '가스켓', SPEC.gasket.outerRadius, LAYER.gasket, SPEC.gasket.wallTop, 14, [9.5, 1.55],
      [gasket], [face.gasket]),
    make('anode', '음극', li.radius, ...stacked(LAYER.anode, li.thickness), 19, [7.2, LAYER.anode + li.thickness / 2],
      [new THREE.Mesh(disc(li.radius, li.thickness), anode)], [face.anode]),
    make('spacer', '스페이서', sp.radius, ...stacked(LAYER.spacer, sp.thickness), 22.5, [7.45, LAYER.spacer + sp.thickness / 2],
      [new THREE.Mesh(disc(sp.radius, sp.thickness), spacerSteel)], [face.spacer]),
    make('spring', '웨이브 스프링', SPEC.spring.outerRadius, LAYER.spring, LAYER.springTop, 26, [6.9, (LAYER.spring + LAYER.springTop) / 2],
      [new THREE.Mesh(springGeometry(), springSteel)], [face.spring]),
    make('cap', '음극 캡', SPEC.cap.flangeRadius, LAYER.capRim, SPEC.cellHeight, 31, [8.1, 3.07],
      [new THREE.Mesh(lathe(capProfile(), capCenter, 192, capShade), steel.clone())], [face.cap], true),
  ];

  const dryFace = face.separator.mesh.material.color.clone();
  const wetFace = new THREE.Color(0xd3dee1);
  return {
    list,
    setCrimp(amount) {
      can.morphTargetInfluences![0] = amount;
      gasket.morphTargetInfluences![0] = amount;
      face.can.setCrimp(amount);
      face.gasket.setCrimp(amount);
    },
    setWetness(spots, amount) {
      spots.forEach((s, i) => wetSpots.value[i].copy(s));
      face.separator.mesh.material.color.lerpColors(dryFace, wetFace, amount);
    },
  };
}
