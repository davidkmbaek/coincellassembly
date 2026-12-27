import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Crimper } from './crimper';
import { createParts, type Part } from './parts';
import { StillRenderer } from './render';
import { LAYER, SPEC } from './spec';
import { STEPS } from './steps';
import { createStudio, useNearbyReflections } from './studio';
import { benchMat } from './textures';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LAST = STEPS.length - 1;

// ───────── 장면 ─────────
useNearbyReflections();
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
const FULL_RATIO = Math.min(devicePixelRatio, 2);
let pixelRatio = FULL_RATIO;
renderer.setPixelRatio(pixelRatio);
renderer.shadowMap.enabled = true;
renderer.localClippingEnabled = true;
renderer.transmissionResolutionScale = 0.5; // 가스켓 뒤로 비치는 상은 절반 해상도로 충분하다
stage.prepend(renderer.domElement);

const scene = new THREE.Scene();
const BACKDROP = new THREE.Color(0x4a5452);
scene.background = BACKDROP;
scene.environment = createStudio(renderer);

const notice = $('notice');
let lostTimer = 0;
renderer.domElement.addEventListener('webglcontextlost', () => {
  lostTimer = window.setTimeout(() => {
    notice.textContent = '3D 화면이 중단되었습니다. 페이지를 새로고침해 주세요.';
    notice.hidden = false;
  }, 2500);
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  // 그려서 만든 환경 반사는 저절로 복구되지 않으므로 다시 만든다.
  clearTimeout(lostTimer);
  notice.hidden = true;
  scene.environment = createStudio(renderer);
  still.resize();
});

const sun = new THREE.DirectionalLight(0xfff8ee, 2.2);
sun.position.set(-35, 70, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 5;
sun.shadow.normalBias = 0.05;
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 10, far: 160 });
scene.add(sun);

const mat = benchMat().normalMap;
mat.repeat.set(60, 60);
const tableMaterial = new THREE.MeshStandardMaterial({
  color: 0x434d4b, roughness: 0.85, normalMap: mat, normalScale: new THREE.Vector2(0.35, 0.35),
});
// 작업대가 멀어질수록 배경색으로 스며들어 지평선이 보이지 않게 한다.
tableMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.backdrop = { value: BACKDROP };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vTable;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTable = position.xy;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vTable;\nuniform vec3 backdrop;')
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      gl_FragColor.rgb = mix(gl_FragColor.rgb, backdrop, smoothstep(40.0, 260.0, length(vTable)));`);
};
const table = new THREE.Mesh(new THREE.CircleGeometry(600, 96), tableMaterial);
table.rotation.x = -Math.PI / 2;
table.receiveShadow = true;
scene.add(table);

const workSpot = new THREE.Mesh(
  new THREE.RingGeometry(12.6, 12.85, 128),
  new THREE.MeshBasicMaterial({ color: 0xe4eae8, transparent: true, opacity: 0.3 }),
);
workSpot.rotation.x = -Math.PI / 2;
workSpot.position.y = 0.02;
scene.add(workSpot);

// ───────── 부품 배치: 조립 순서대로 작업 위치를 시계 방향으로 둘러싼다 ─────────
const parts = createParts();
const RING = 34;
// 바닥면이 작업대와 겹쳐 깜박이지 않도록 살짝 띄운다.
const TABLE_GAP = 0.05;
const homes = new Map<Part, THREE.Vector3>();
parts.list.forEach((part, i) => {
  const a = (i / parts.list.length) * Math.PI * 2 - Math.PI / 2 - Math.PI / 8;
  homes.set(part, new THREE.Vector3(Math.cos(a) * RING * 1.15, part.restY + TABLE_GAP, Math.sin(a) * RING));
  scene.add(part.object);
});
const stepOfPart = new Map(parts.list.map((p) => [p, STEPS.findIndex((s) => s.part === p.id)]));
const electrolyteStep = STEPS.findIndex((s) => s.effect === 'electrolyte');
const crimpStep = STEPS.findIndex((s) => s.effect === 'crimp');

// 바닥에 닿은 부품 아래의 짙은 그늘
const contactMap = (() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  // 반지름 1/1.3 지점이 부품 가장자리다.
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.74, 'rgba(0,0,0,1)');
  g.addColorStop(0.8, 'rgba(0,0,0,.5)');
  g.addColorStop(0.88, 'rgba(0,0,0,.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
})();
const contacts = parts.list.map((part) => {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(part.radius * 2.6, part.radius * 2.6),
    new THREE.MeshBasicMaterial({ map: contactMap, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.01;
  // 투명한 가스켓과 바닥에서 뜬 스프링은 안쪽까지 어두워지면 안 된다.
  mesh.visible = part.id !== 'gasket' && part.id !== 'spring';
  scene.add(mesh);
  return mesh;
});
function poseContact(part: Part, i: number, p: number) {
  const { x, y, z } = part.object.position;
  contacts[i].position.x = x;
  contacts[i].position.z = z;
  const seated = part.id !== 'can' && p > 0.5;
  contacts[i].material.opacity = seated ? 0 : 0.6 * (1 - smoothstep(y - part.restY, 0.1, 5)) * (part.id === 'can' ? 1 - section : 1);
}

// ───────── 피펫과 전해액 방울 ─────────
const pipette = new THREE.Group();
const tip = new THREE.Mesh(
  new THREE.CylinderGeometry(1.7, 0.35, 15, 40, 1, true),
  new THREE.MeshPhysicalMaterial({
    color: 0xf2f6f6, roughness: 0.2, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false,
  }),
);
tip.position.y = 7.5;
const liquidMaterial = new THREE.MeshPhysicalMaterial({
  color: 0x8fb3c2, roughness: 0.02, transmission: 0.9, ior: 1.4, thickness: 1.4,
});
pipette.add(tip);
scene.add(pipette);
const TIP_Y = 7;
const WET_SURFACE = LAYER.separator + SPEC.separator.thickness;
/** 방울이 떨어지는 자리 [x, z]: 가운데와 네 방향 */
const DROP_SPOTS = [[0, 0], [4.6, 0], [0, 4.6], [-4.6, 0], [0, -4.6]];
const DROP_FIRST = 0.18;
const DROP_EVERY = 0.12;
const DROP_FALL = 0.06;
const drops = DROP_SPOTS.map(() => {
  const drop = new THREE.Mesh(new THREE.SphereGeometry(0.75, 40, 28), liquidMaterial);
  scene.add(drop);
  return drop;
});
const wetSpots = DROP_SPOTS.map(([x, z]) => new THREE.Vector3(x, z, 0));

function poseElectrolyte(p: number) {
  const active = p > 0 && p < 1;
  pipette.visible = active;
  // 방울을 놓고 나면 다음 자리로 옮겨 간다.
  const at = clamp((p - DROP_FIRST) / DROP_EVERY - 0.1, 0, DROP_SPOTS.length - 1);
  const from = DROP_SPOTS[Math.floor(at)];
  const to = DROP_SPOTS[Math.ceil(at)];
  const k = smoothstep(at % 1, 0.05, 0.6);
  const height = smoothstep(p, 0, 0.13) * (1 - smoothstep(p, 0.8, 1));
  pipette.position.set(lerp(from[0], to[0], k), lerp(45, TIP_Y, height), lerp(from[1], to[1], k));

  drops.forEach((drop, i) => {
    const release = DROP_FIRST + i * DROP_EVERY;
    const fall = (p - release) / DROP_FALL;
    const soak = (p - release - DROP_FALL) / 0.09;
    const [x, z] = DROP_SPOTS[i];
    drop.visible = active && fall > -0.6 && soak < 1;
    if (soak > 0) {
      // 닿으면 납작하게 퍼지며 스며든다.
      drop.position.set(x, WET_SURFACE, z);
      drop.scale.set(1 + soak * 1.8, Math.max(0.01, 0.55 * (1 - soak)), 1 + soak * 1.8);
    } else {
      const f = Math.max(0, fall);
      drop.position.set(x, lerp(TIP_Y - 0.4, WET_SURFACE, f * f), z);
      drop.scale.setScalar(clamp(1 + fall / 0.6, 0.01, 1));
    }
    const spread = clamp((p - release - DROP_FALL) / (0.98 - release - DROP_FALL), 0, 1);
    wetSpots[i].z = 8.6 * Math.pow(spread, 0.6);
  });
  parts.setWetness(wetSpots, smoothstep(p, 0.2, 0.95));
}

// ───────── 크림퍼 ─────────
const crimper = new Crimper();
scene.add(crimper.object);
let cellLift = 0;
/** 크림핑 전에 분해도로 건너뛰면 가장자리를 말았다 펴는 모습을 보이지 않는다. */
let skipCrimp = false;

function poseCrimper(p: number) {
  const { lift, crimp } = crimper.pose(exploded || explode > 0 ? Math.round(p) : p);
  cellLift = lift;
  parts.setCrimp(skipCrimp ? 0 : crimp * (1 - smoothstep(explode, 0, 0.35)));
}

// ───────── 상태: timeline 하나로 모든 단계의 자세를 계산하므로 앞뒤로 자유롭게 움직인다 ─────────
let timeline = 0;
let target = 0;
let explode = 0;
let exploded = false;
let playing = false;
/** 단면 보기의 진행 정도(0~1)와 켜짐 여부 */
let section = 0;
let sectioned = false;
/** 연출이 있는 단계는 다른 단계보다 천천히 진행한다. */
const PACE = STEPS.map((s) => (s.effect === 'crimp' ? 5 : s.effect === 'electrolyte' ? 3.4 : 1));

/** 들어 올리고 → 옮기고 → 내려놓기 */
function posePart(part: Part) {
  // 한 단계의 끝에 잠깐 멈추는 시간을 둔다.
  const p = clamp((timeline - stepOfPart.get(part)! + 1) / 0.85, 0, 1);
  const home = homes.get(part)!;
  const seat = part.seatY + part.explodeY * smoothstep(explode, 0, 1) + cellLift;
  const across = smoothstep(p, 0.15, 0.62);
  const top = 11;
  const y = p < 0.4
    ? lerp(home.y, top, smoothstep(p, 0, 0.4))
    : lerp(top, seat, smoothstep(p, 0.55, 1));
  part.object.position.set(home.x * (1 - across), p >= 1 ? seat : y, home.z * (1 - across));
  part.object.rotation.x = part.flips ? Math.PI * (1 - smoothstep(p, 0.2, 0.6)) : 0;
  return p;
}

/** 자리에 놓인 부품만 앞쪽 절반을 잘라 낸다. */
function cutPart(part: Part) {
  const settled = smoothstep(timeline - stepOfPart.get(part)! + 1, 0.85, 1);
  const cut = settled * section;
  part.cutPlane.constant = cut > 0 ? part.object.position.z + (part.radius + 0.5) * (1 - cut) : 1e4;
  for (const face of part.faces) face.mesh.visible = cut === 1;
  return cut;
}

// ───────── 카메라 ─────────
const camera = new THREE.PerspectiveCamera(32, 1, 1, 900);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.minDistance = 18;
controls.maxDistance = 480;
controls.maxPolarAngle = Math.PI * 0.49;

type View = 'overview' | 'close' | 'exploded' | 'press' | 'section';
const VIEWS: Record<View, { dir: [number, number, number]; look: number; distance: number }> = {
  overview: { dir: [0, 1, 0.8], look: 0, distance: 156 },
  close: { dir: [0.25, 0.95, 1], look: 1.5, distance: 66 },
  exploded: { dir: [0.35, 0.34, 1], look: 16, distance: 90 },
  press: { dir: [0.3, 0.5, 1], look: 5, distance: 74 },
  section: { dir: [0.1, 0.34, 1], look: 1.8, distance: 52 },
};
let view: View = 'overview';
let flight: { from: THREE.Vector3; fromLook: THREE.Vector3; to: THREE.Vector3; toLook: THREE.Vector3; t: number } | null = null;

/** 가로로 좁은 화면에서 양옆이 잘리지 않도록 물러나는 배율 */
function fitScale(v: View, aspect: number) {
  const needed = { exploded: 0.75, section: 1.45, overview: 1.25, close: 1.25, press: 1.1 }[v];
  return Math.max(1, needed / aspect);
}

function flyTo(next: View, instant = false) {
  view = next;
  const v = VIEWS[next];
  const fit = fitScale(next, camera.aspect);
  const toLook = new THREE.Vector3(0, v.look, 0);
  const to = new THREE.Vector3(...v.dir).normalize().multiplyScalar(v.distance * fit).add(toLook);
  if (instant || reducedMotion) {
    flight = null;
    camera.position.copy(to);
    controls.target.copy(toLook);
  } else {
    flight = { from: camera.position.clone(), fromLook: controls.target.clone(), to, toLook, t: 0 };
  }
}
controls.addEventListener('start', () => (flight = null));

function viewForState(): View {
  if (exploded) return 'exploded';
  if (target === 0) return 'overview';
  if (sectioned) return 'section';
  const pressing = target === crimpStep && timeline > crimpStep - 1 && timeline < crimpStep;
  return pressing ? 'press' : 'close';
}

// ───────── 화면 요소 ─────────
const stepButtons = STEPS.map((step, i) => {
  const li = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = step.title;
  button.addEventListener('click', () => goTo(i));
  li.append(button);
  $('steps').append(li);
  return button;
});

const labels = parts.list.map((part) => {
  const el = document.createElement('span');
  el.textContent = part.name;
  $('labels').append(el);
  return el;
});

const SVG = 'http://www.w3.org/2000/svg';
const leaders = parts.list.map(() => {
  const g = document.createElementNS(SVG, 'g');
  const line = document.createElementNS(SVG, 'polyline');
  const dot = document.createElementNS(SVG, 'circle');
  dot.setAttribute('r', '3');
  g.append(line, dot);
  document.getElementById('leaders')!.append(g);
  return { g, line, dot };
});

let shownStep = -1;
function showStep(i: number) {
  if (i === shownStep) return;
  shownStep = i;
  stepButtons.forEach((b, k) => {
    b.classList.toggle('done', k < i);
    if (k === i) b.setAttribute('aria-current', 'step');
    else b.removeAttribute('aria-current');
  });
  const list = $('steps');
  const li = stepButtons[i].parentElement!;
  list.scrollTo({
    left: li.offsetLeft - (list.clientWidth - li.offsetWidth) / 2,
    top: li.offsetTop - (list.clientHeight - li.offsetHeight) / 2,
    behavior: reducedMotion ? 'auto' : 'smooth',
  });
  $('detail-title').textContent = STEPS[i].title;
  $('detail-text').textContent = STEPS[i].text;
  $<HTMLButtonElement>('prev').disabled = i === 0;
  $<HTMLButtonElement>('next').disabled = i === LAST;
}

function syncButtons() {
  $('explode').setAttribute('aria-pressed', String(exploded));
  $('explode').textContent = exploded ? '다시 합치기' : '분해도';
  $('section').setAttribute('aria-pressed', String(sectioned));
  $('play').textContent = playing ? '일시 정지' : '자동 재생';
}

function refreshView() {
  const next = viewForState();
  if (next !== view) flyTo(next);
}

function goTo(i: number) {
  playing = false;
  exploded = false;
  target = clamp(i, 0, LAST);
  showStep(target);
  syncButtons();
  refreshView();
}

$('prev').addEventListener('click', () => goTo(shownStep - 1));
$('next').addEventListener('click', () => goTo(shownStep + 1));
$('reset-view').addEventListener('click', () => flyTo(viewForState()));
$('explode').addEventListener('click', () => {
  const next = !exploded;
  skipCrimp = next && timeline <= crimpStep - 1;
  goTo(LAST);
  exploded = next;
  syncButtons();
  refreshView();
});
$('section').addEventListener('click', () => {
  sectioned = !sectioned;
  // 아직 조립된 것이 없으면 완성된 셀의 단면을 보여 준다.
  if (sectioned && target === 0) goTo(LAST);
  syncButtons();
  refreshView();
});
$('play').addEventListener('click', () => {
  if (playing) {
    // 진행 중이던 단계까지만 마치고 멈춘다.
    goTo(Math.ceil(timeline));
    return;
  }
  exploded = false;
  if (timeline >= LAST) timeline = 0;
  playing = true;
  target = LAST;
  syncButtons();
  refreshView();
});
addEventListener('keydown', (e) => {
  // Alt+화살표 같은 브라우저 단축키는 건드리지 않는다.
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.key === 'ArrowRight') goTo(shownStep + 1);
  else if (e.key === 'ArrowLeft') goTo(shownStep - 1);
});

/** 금형이 움직이는 동안에는 이름표가 화면을 가리지 않게 숨긴다. */
const hasSectionLabel = (cut: number) => cut === 1 && explode === 0 && cellLift === 0;

const anchor = new THREE.Vector3();
const cameraRight = new THREE.Vector3();
/** 단면에서 부품은 얇게 겹쳐 있으므로 이름을 오른쪽에 세로로 늘어놓고 선으로 잇는다. */
function placeSectionLabels(cuts: number[]) {
  const { clientWidth: w, clientHeight: h } = stage;
  const shown = parts.list
    .map((part, i) => ({ part, i }))
    .filter(({ i }) => hasSectionLabel(cuts[i]))
    .sort((a, b) => b.part.pointer[1] - a.part.pointer[1]);
  const small = w < 600;
  const row = small ? 24 : 32;
  const toScreen = (x: number, y: number): [number, number] => {
    anchor.set(x, y, 0).project(camera);
    return [((anchor.x + 1) / 2) * w, ((1 - anchor.y) / 2) * h];
  };
  const [columnX, middleY] = toScreen(12, 1.6 + cellLift);
  const listed = new Set<number>();
  shown.forEach(({ part, i }, k) => {
    listed.add(i);
    const [x, y] = toScreen(part.pointer[0], part.pointer[1] + cellLift);
    const labelX = Math.max(x + 16, Math.min(columnX, w - (small ? 84 : 120)));
    const labelY = middleY + (k - (shown.length - 1) / 2) * row;
    const elbow = labelX - (small ? 6 : 14);
    leaders[i].line.setAttribute('points', `${x},${y} ${elbow},${labelY} ${labelX},${labelY}`);
    leaders[i].dot.setAttribute('cx', String(x));
    leaders[i].dot.setAttribute('cy', String(y));
    labels[i].style.left = `${labelX}px`;
    labels[i].style.top = `${labelY}px`;
    labels[i].classList.add('visible', 'side');
  });
  leaders.forEach(({ g }, i) => g.classList.toggle('visible', listed.has(i)));
}

function placeLabels(progress: number[], cuts: number[]) {
  const { clientWidth: w, clientHeight: h } = stage;
  cameraRight.setFromMatrixColumn(camera.matrixWorld, 0);
  parts.list.forEach((part, i) => {
    if (hasSectionLabel(cuts[i])) return;
    const onTable = progress[i] === 0;
    const spread = explode > 0.6 && progress[i] === 1;
    const el = labels[i];
    el.classList.toggle('visible', onTable || spread);
    el.classList.toggle('side', spread);
    anchor.copy(part.object.position);
    if (spread) anchor.addScaledVector(cameraRight, part.radius + 0.8);
    else anchor.z += part.radius + 1;
    anchor.project(camera);
    el.style.left = `${((anchor.x + 1) / 2) * w}px`;
    el.style.top = `${((1 - anchor.y) / 2) * h}px`;
  });
}

// ───────── 갱신 ─────────
const still = new StillRenderer(renderer, scene, camera, sun, 13);

/**
 * 느린 기기에서는 움직이는 동안만 해상도를 낮춘다. 멈추면 항상 원래 해상도로 그리고,
 * 움직임이 계속 빠르면 낮췄던 해상도를 다시 올려 본다.
 */
let movingRatio = FULL_RATIO;
let slow = 0;
let fast = 0;
let stillFor = 0;
/** 올렸다가 다시 느려지면 다음 시도까지 더 오래 기다린다. */
let retryAfter = 3;
let warmUp = 1.5; // 첫 화면을 준비하느라 끊기는 시간은 세지 않는다

function setRatio(ratio: number) {
  if (ratio === pixelRatio) return;
  pixelRatio = ratio;
  resize();
}

function adaptResolution(changed: boolean, dt: number) {
  warmUp -= dt;
  if (!changed) {
    stillFor += dt;
    if (stillFor > 0.2) setRatio(FULL_RATIO);
    return;
  }
  // 멈춰 있다가 막 움직인 프레임의 시간은 움직임의 속도가 아니다.
  if (stillFor === 0 && warmUp < 0) {
    const isSlow = dt > 1 / 32;
    slow = isSlow ? slow + dt : Math.max(0, slow - dt);
    fast = dt < 1 / 50 ? fast + dt : 0;
    if (slow > 1.2 && movingRatio > 1) {
      if (movingRatio < FULL_RATIO) retryAfter = Math.min(60, retryAfter * 2);
      movingRatio = Math.max(1, movingRatio - 0.5);
      slow = fast = 0;
    } else if (fast > retryAfter && movingRatio < FULL_RATIO) {
      movingRatio = Math.min(FULL_RATIO, movingRatio + 0.5);
      retryAfter = Math.min(60, retryAfter * 2);
      slow = fast = 0;
    }
  }
  stillFor = 0;
  setRatio(movingRatio);
}

/** 지난 프레임과 달라진 것이 있는지. 회전 감속의 끝자락처럼 눈에 안 띄는 변화는 무시한다. */
let lastState: number[] = [];
function hasChanged() {
  const { position: c, aspect } = camera;
  const { target: t } = controls;
  // 카메라는 화면에서 약 1/4 픽셀에 해당하는 거리보다 적게 움직이면 멈춘 것으로 본다.
  const step = c.distanceTo(t) * 1e-4;
  const moved = (values: number[], from: number, tolerance: number) =>
    values.some((v, i) => !(Math.abs(v - lastState[from + i]) < tolerance));
  const scene = [timeline, explode, section, aspect];
  const eye = [c.x, c.y, c.z, t.x, t.y, t.z];
  const changed = moved(scene, 0, 1e-4) || moved(eye, scene.length, step);
  if (changed) lastState = [...scene, ...eye];
  return changed;
}

function resize() {
  const { clientWidth: w, clientHeight: h } = stage;
  if (!w || !h) return;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h);
  still.resize();
  // 보고 있던 각도는 그대로 두고 거리만 새 화면 비율에 맞춘다.
  const ratio = fitScale(view, w / h) / fitScale(view, camera.aspect);
  const refit = (p: THREE.Vector3, look: THREE.Vector3) => p.sub(look).multiplyScalar(ratio).add(look);
  if (flight) {
    refit(flight.from, flight.fromLook);
    refit(flight.to, flight.toLook);
  }
  refit(camera.position, controls.target);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

function advance(dt: number) {
  const wantExplode = exploded && timeline >= LAST ? 1 : 0;
  explode = reducedMotion
    ? wantExplode
    : explode + clamp(wantExplode - explode, -dt / 1.1, dt / 1.1);

  if (explode === 1 || !exploded) skipCrimp = false;
  const wantSection = sectioned ? 1 : 0;
  section = reducedMotion ? wantSection : section + clamp(wantSection - section, -dt / 0.6, dt / 0.6);

  // 분해된 상태라면 먼저 합친 뒤에 단계를 옮긴다.
  if (explode === 0 || exploded) {
    const gap = target - timeline;
    const current = clamp(gap > 0 ? Math.floor(timeline) + 1 : Math.ceil(timeline), 0, LAST);
    // 분해도로 갈 때나 여러 단계를 건너뛸 때는 연출을 기다리지 않는다.
    const pace = exploded || Math.abs(gap) > 1.001 && !playing ? 1 : PACE[current];
    const speed = (playing ? 0.42 : Math.max(0.62, Math.abs(gap) * 1.1)) / pace;
    timeline = reducedMotion && !playing ? target : timeline + clamp(gap, -speed * dt, speed * dt);
  }
  if (playing) {
    showStep(Math.min(LAST, Math.ceil(timeline)));
    if (timeline >= LAST) {
      playing = false;
      syncButtons();
    }
  }
}

const clock = new THREE.Timer();
clock.connect(document);
renderer.setAnimationLoop((now) => {
  clock.update(now);
  const dt = Math.min(clock.getDelta(), 0.1);
  advance(dt);

  poseCrimper(clamp(timeline - crimpStep + 1, 0, 1));
  const progress = parts.list.map(posePart);
  const cuts = parts.list.map(cutPart);
  parts.list.forEach((part, i) => poseContact(part, i, progress[i]));
  poseElectrolyte(clamp(timeline - electrolyteStep + 1, 0, 1));

  refreshView();
  if (flight) {
    flight.t = Math.min(1, flight.t + dt / 1.3);
    const k = smoothstep(flight.t, 0, 1);
    camera.position.lerpVectors(flight.from, flight.to, k);
    controls.target.lerpVectors(flight.fromLook, flight.toLook, k);
    if (flight.t === 1) flight = null;
  }
  // 관성이 프레임 속도와 상관없이 같은 시간에 잦아들게 한다.
  controls.dampingFactor = 1 - Math.pow(0.93, Math.max(dt, 0.001) * 60);
  controls.update();
  camera.updateMatrixWorld();
  placeLabels(progress, cuts);
  placeSectionLabels(cuts);
  const changed = hasChanged();
  adaptResolution(changed, dt);
  still.render(changed);
});

resize();
flyTo('overview', true);
showStep(0);
notice.hidden = true;
