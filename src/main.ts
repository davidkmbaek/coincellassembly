import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createParts, type Part } from './parts';
import { StillRenderer } from './render';
import { LAYER, SPEC } from './spec';
import { STEPS } from './steps';
import { createStudio, useNearbyReflections } from './studio';
import { benchMat } from './textures';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LAST = STEPS.length - 1;

// ───────── 장면 ─────────
useNearbyReflections();
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(pixelRatio);
renderer.shadowMap.enabled = true;
renderer.transmissionResolutionScale = 0.5; // 가스켓 뒤로 비치는 상은 절반 해상도로 충분하다
stage.prepend(renderer.domElement);

const scene = new THREE.Scene();
const BACKDROP = new THREE.Color(0x4a5452);
scene.background = BACKDROP;
scene.environment = createStudio(renderer);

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
  contacts[i].material.opacity = seated ? 0 : 0.6 * (1 - smoothstep(y - part.restY, 0.1, 5));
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
const DROPS = 5;
const TIP_Y = 7;
const drops = Array.from({ length: DROPS }, () => {
  const drop = new THREE.Mesh(new THREE.SphereGeometry(0.75, 40, 28), liquidMaterial);
  scene.add(drop);
  return drop;
});

function poseElectrolyte(p: number) {
  const active = p > 0 && p < 1;
  pipette.visible = active;
  const inOut = smoothstep(p, 0, 0.2) * (1 - smoothstep(p, 0.82, 1));
  pipette.position.set(0, lerp(45, TIP_Y, inOut), 0);
  drops.forEach((drop, i) => {
    const q = (p - 0.22 - i * 0.1) / 0.14;
    drop.visible = active && q > 0 && q < 1;
    drop.position.y = lerp(TIP_Y - 0.3, LAYER.separator + SPEC.separator.thickness, q * q);
  });
  parts.setWetness(smoothstep(p, 0.32, 0.85));
}

// ───────── 상태: timeline 하나로 모든 단계의 자세를 계산하므로 앞뒤로 자유롭게 움직인다 ─────────
let timeline = 0;
let target = 0;
let explode = 0;
let exploded = false;
let playing = false;

/** 들어 올리고 → 옮기고 → 내려놓기 */
function posePart(part: Part) {
  // 한 단계의 끝에 잠깐 멈추는 시간을 둔다.
  const p = clamp((timeline - stepOfPart.get(part)! + 1) / 0.85, 0, 1);
  const home = homes.get(part)!;
  const seat = part.seatY + part.explodeY * smoothstep(explode, 0, 1);
  const across = smoothstep(p, 0.15, 0.62);
  const top = 11;
  const y = p < 0.4
    ? lerp(home.y, top, smoothstep(p, 0, 0.4))
    : lerp(top, seat, smoothstep(p, 0.55, 1));
  part.object.position.set(home.x * (1 - across), p >= 1 ? seat : y, home.z * (1 - across));
  part.object.rotation.x = part.flips ? Math.PI * (1 - smoothstep(p, 0.2, 0.6)) : 0;
  return p;
}

// ───────── 카메라 ─────────
const camera = new THREE.PerspectiveCamera(32, 1, 1, 900);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.minDistance = 18;
controls.maxDistance = 260;
controls.maxPolarAngle = Math.PI * 0.49;

type View = 'overview' | 'close' | 'exploded';
const VIEWS: Record<View, { dir: [number, number, number]; look: number; distance: number }> = {
  overview: { dir: [0, 1, 0.8], look: 0, distance: 156 },
  close: { dir: [0.25, 0.95, 1], look: 1.5, distance: 66 },
  exploded: { dir: [0.35, 0.34, 1], look: 16, distance: 90 },
};
let view: View = 'overview';
let flight: { from: THREE.Vector3; fromLook: THREE.Vector3; to: THREE.Vector3; toLook: THREE.Vector3; t: number } | null = null;

function flyTo(next: View, instant = false) {
  view = next;
  const v = VIEWS[next];
  // 세로로 긴 화면에서는 가로 폭이 잘리지 않도록 물러난다.
  const fit = Math.max(1, (next === 'exploded' ? 0.75 : 1.25) / camera.aspect);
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
  return target === 0 ? 'overview' : 'close';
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
  goTo(LAST);
  exploded = next;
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
  if (e.key === 'ArrowRight') goTo(shownStep + 1);
  else if (e.key === 'ArrowLeft') goTo(shownStep - 1);
});

const anchor = new THREE.Vector3();
const cameraRight = new THREE.Vector3();
function placeLabels(progress: number[]) {
  const { clientWidth: w, clientHeight: h } = stage;
  cameraRight.setFromMatrixColumn(camera.matrixWorld, 0);
  parts.list.forEach((part, i) => {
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

/** 움직임이 느린 기기에서는 해상도를 단계적으로 낮춘다. */
let slow = 0;
function adaptResolution(dt: number) {
  slow = dt > 1 / 32 ? slow + dt : Math.max(0, slow - dt);
  if (slow > 1.2 && pixelRatio > 1) {
    pixelRatio = Math.max(1, pixelRatio - 0.5);
    slow = 0;
    resize();
  }
}

/** 지난 프레임과 달라진 것이 있는지. 회전 감속의 끝자락처럼 눈에 안 띄는 변화는 무시한다. */
let lastState: number[] = [];
function hasChanged() {
  const { position: c, aspect } = camera;
  const { target: t } = controls;
  const state = [timeline, explode, aspect, c.x, c.y, c.z, t.x, t.y, t.z];
  const changed = state.some((v, i) => !(Math.abs(v - lastState[i]) < 1e-3));
  if (changed) lastState = state;
  return changed;
}

function resize() {
  const { clientWidth: w, clientHeight: h } = stage;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h);
  still.resize();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

function advance(dt: number) {
  const wantExplode = exploded && timeline >= LAST ? 1 : 0;
  explode = reducedMotion
    ? wantExplode
    : explode + clamp(wantExplode - explode, -dt / 1.1, dt / 1.1);

  // 분해된 상태라면 먼저 합친 뒤에 단계를 옮긴다.
  if (explode === 0 || exploded) {
    const gap = target - timeline;
    const speed = playing ? 0.42 : Math.max(0.62, Math.abs(gap) * 1.1);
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

  const progress = parts.list.map(posePart);
  parts.list.forEach((part, i) => poseContact(part, i, progress[i]));
  poseElectrolyte(clamp(timeline - electrolyteStep + 1, 0, 1));
  parts.setCrimp(smoothstep(timeline - crimpStep + 1, 0.15, 0.8) * (1 - smoothstep(explode, 0, 0.35)));

  if (flight) {
    flight.t = Math.min(1, flight.t + dt / 1.3);
    const k = smoothstep(flight.t, 0, 1);
    camera.position.lerpVectors(flight.from, flight.to, k);
    controls.target.lerpVectors(flight.fromLook, flight.toLook, k);
    if (flight.t === 1) flight = null;
  }
  controls.update();
  camera.updateMatrixWorld();
  placeLabels(progress);
  const changed = hasChanged();
  if (changed) adaptResolution(dt);
  still.render(changed);
});

resize();
flyTo('overview', true);
showStep(0);
