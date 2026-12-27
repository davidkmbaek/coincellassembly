import * as THREE from 'three';
import { disc, lathe, roundPath, shell, type Corner } from './profile';
import { LAYER, SPEC } from './spec';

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

const CRIMP_SAMPLES = 14;

function noiseTexture(size: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** 유리섬유처럼 가는 선이 엉킨 요철 */
const fiberTexture = () =>
  noiseTexture(1024, (ctx) => {
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * 1024;
      const y = Math.random() * 1024;
      const a = Math.random() * Math.PI * 2;
      const l = 8 + Math.random() * 28;
      ctx.strokeStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.16)';
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
  });

/** 무른 금속 표면의 잔 얼룩 */
const grainTexture = () =>
  noiseTexture(512, (ctx) => {
    for (let i = 0; i < 14000; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.14)';
      const s = 1 + Math.random() * 4;
      ctx.fillRect(Math.random() * 512, Math.random() * 512, s, s);
    }
  });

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
    return lathe(shell(line, t), centerY);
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
    [topRadius - t / 2, y, 0.2],
    [flangeRadius - t / 2, y, 0.2],
    [flangeRadius - t / 2, LAYER.capRim],
  ]);
  return lathe(shell(line, t), centerY);
}

function springGeometry() {
  const { innerRadius: a, outerRadius: b, thickness, waves } = SPEC.spring;
  const h = thickness / 2;
  const amplitude = (LAYER.springTop - LAYER.spring - thickness) / 2;
  const mid = (a + b) / 2;
  const geo = lathe(
    roundPath([[mid, -h], [b, -h, 0.05], [b, h, 0.05], [a, h, 0.05], [a, -h, 0.05], [mid, -h]]),
    0,
    240,
  );
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const angle = Math.atan2(pos.getX(i), pos.getZ(i));
    pos.setY(i, pos.getY(i) + amplitude * Math.cos(waves * angle));
  }
  geo.computeVertexNormals();
  return geo;
}

export function createParts(): PartSet {
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.24 });
  const spacerSteel = new THREE.MeshStandardMaterial({ color: 0xb4b7ba, metalness: 1, roughness: 0.34 });
  const springSteel = new THREE.MeshStandardMaterial({ color: 0xaeb4bd, metalness: 1, roughness: 0.18 });
  const lithium = new THREE.MeshStandardMaterial({
    color: 0xd9d8d2, metalness: 0.9, roughness: 0.52, bumpMap: grainTexture(), bumpScale: 1.2,
  });
  const foil = new THREE.MeshStandardMaterial({ color: 0xd6d8da, metalness: 1, roughness: 0.4 });
  const coating = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.88 });
  const separator = new THREE.MeshStandardMaterial({
    color: 0xf6f7f5, roughness: 0.95, bumpMap: fiberTexture(), bumpScale: 2,
  });
  const plastic = new THREE.MeshPhysicalMaterial({
    color: 0xe6f0f2, roughness: 0.16, transparent: true, opacity: 0.42,
    side: THREE.DoubleSide, depthWrite: false, clearcoat: 1,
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
      [new THREE.Mesh(disc(SPEC.separator.radius, SPEC.separator.thickness), separator)]),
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
      separator.roughness = 0.95 - 0.6 * amount;
      separator.bumpScale = 2 - 1.4 * amount;
    },
  };
}
