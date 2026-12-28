import * as THREE from 'three';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** 끌고 다니는 높이 */
const HOLD = 7;
/** 가운데에서 이 거리 안에 놓으면 조립하려는 것으로 본다. */
const DROP_RADIUS = 14;
/** 끌고 갈 수 있는 가장 먼 거리 */
const REACH = 62;
const RETURN_TIME = 0.6;

export interface Item {
  object: THREE.Object3D;
  /** 작업대에 놓였을 때의 자리 */
  home: THREE.Vector3;
  radius: number;
  /** 세워 둔 물건은 높이도 잡을 수 있다. */
  height?: number;
  flips?: boolean;
  step: number;
}

/** 제자리를 떠나 있는 물건. held: 끌고 있음, back: 제자리로 돌아감, placing: 올바르게 놓여 조립되는 중 */
interface Loose {
  mode: 'held' | 'back' | 'placing';
  from: THREE.Vector3;
  at: THREE.Vector3;
  grab: THREE.Vector3;
  t: number;
}

/** 들어 올리고 → 옮기고 → 내려놓는 길 위의 한 점 */
export function travel(out: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3, k: number) {
  const across = smoothstep(k, 0.2, 0.75);
  const y = k < 0.5
    ? lerp(from.y, Math.max(from.y, HOLD), smoothstep(k, 0, 0.35))
    : lerp(Math.max(from.y, HOLD), to.y, smoothstep(k, 0.6, 1));
  return out.set(lerp(from.x, to.x, across), y, lerp(from.z, to.z, across));
}

/** 직접 조립: 작업대의 물건을 끌어서 가운데에 놓는다. 순서 판정은 onDrop이 맡는다. */
export class HandAssembly {
  private readonly loose = new Map<Item, Loose>();
  private held: Item | null = null;
  private pointerId = -1;
  private readonly pointer = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0));

  constructor(
    private readonly stage: HTMLElement,
    private readonly camera: THREE.Camera,
    private readonly items: Item[],
    private readonly canGrab: (item: Item) => boolean,
    /** 가운데에 놓았을 때 부른다. 올바른 순서면 true를 돌려준다. */
    private readonly onDrop: (item: Item) => boolean,
  ) {
    // 부품을 잡았을 때는 화면 회전보다 먼저 받아서 회전이 시작되지 않게 한다.
    stage.addEventListener('pointerdown', (e) => this.grab(e), { capture: true });
    stage.addEventListener('pointermove', (e) => {
      if (this.held && e.pointerId === this.pointerId) this.aim(e);
    });
    stage.addEventListener('pointerup', (e) => {
      if (!this.held || e.pointerId !== this.pointerId) return;
      this.aim(e);
      this.release(true);
    });
    const cancel = (e: PointerEvent) => {
      if (e.pointerId === this.pointerId) this.release(false);
    };
    stage.addEventListener('pointercancel', cancel);
    stage.addEventListener('lostpointercapture', cancel);
  }

  get holding() {
    return this.held !== null;
  }
  /** 화면을 계속 새로 그려야 하는지 */
  get busy() {
    return this.loose.size > 0;
  }

  /** 끌던 것을 놓고 제자리로 돌려보낸다. */
  cancel() {
    this.release(false);
  }

  /** 올바르게 놓인 물건이 조립 동작을 시작할 위치 */
  placingFrom(item: Item) {
    const l = this.loose.get(item);
    return l?.mode === 'placing' ? l.from : null;
  }

  /**
   * 제자리를 떠난 물건의 자세를 정한다. 여기서 정했으면 true.
   * p는 이 물건의 조립 진행 정도, seat는 조립될 위치, wanted는 조립된 상태로 가는 중인지.
   */
  pose(item: Item, p: number, seat: THREE.Vector3, wanted: boolean, dt: number, instant: boolean) {
    const l = this.loose.get(item);
    if (!l) return false;
    if (l.mode === 'placing') {
      if (p >= 1) {
        this.loose.delete(item);
        return false;
      }
      if (p === 0 && !wanted) this.sendBack(l);
      else travel(l.at, l.from, seat, p);
    }
    if (l.mode === 'held') {
      l.t += dt;
      l.at.y = lerp(l.from.y, HOLD, instant ? 1 : smoothstep(l.t, 0, 0.18));
      const hit = this.hitPlane(l.at.y);
      if (hit) {
        l.at.x = hit.x + l.grab.x;
        l.at.z = hit.z + l.grab.z;
        const far = Math.hypot(l.at.x, l.at.z);
        if (far > REACH) {
          l.at.x *= REACH / far;
          l.at.z *= REACH / far;
        }
      }
    } else if (l.mode === 'back') {
      l.t = instant ? 1 : Math.min(1, l.t + dt / RETURN_TIME);
      travel(l.at, l.from, item.home, l.t);
      if (l.t === 1) this.loose.delete(item);
    }
    item.object.position.copy(l.at);
    if (item.flips) {
      // 가운데로 가져올수록 뒤집힌다. 세워지는 동안 작업대에 닿지 않게 더 들어 올린다.
      const turn = Math.PI * smoothstep(Math.hypot(l.at.x, l.at.z), DROP_RADIUS, 30);
      item.object.rotation.z = turn;
      item.object.position.y += 5 * Math.sin(turn);
    }
    return true;
  }

  private aim(e: PointerEvent) {
    const box = this.stage.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      1 - ((e.clientY - box.top) / box.height) * 2,
    );
  }

  /** 포인터가 가리키는, 높이 y인 수평면 위의 점 */
  private hitPlane(y: number) {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.plane.constant = -y;
    return this.raycaster.ray.intersectPlane(this.plane, new THREE.Vector3());
  }

  /** 얇은 고리도 쉽게 잡히도록 모양 대신 부품이 차지하는 원으로 고른다. */
  private pick(): Item | null {
    let best: Item | null = null;
    let bestScore = 1;
    for (const item of this.items) {
      if (!this.canGrab(item)) continue;
      const { position } = item.object;
      let distance = Infinity;
      if (item.height) {
        const top = position.clone().setY(position.y + item.height);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        distance = Math.sqrt(this.raycaster.ray.distanceSqToSegment(position, top));
      } else {
        const hit = this.hitPlane(position.y);
        if (hit) distance = Math.hypot(hit.x - position.x, hit.z - position.z);
      }
      const score = distance / (item.radius + 1.5);
      if (score < bestScore) {
        best = item;
        bestScore = score;
      }
    }
    return best;
  }

  private grab(e: PointerEvent) {
    // 끄는 도중 다른 손가락이 닿아도 화면이 움직이지 않게 한다.
    if (this.held) {
      e.stopPropagation();
      return;
    }
    if (!e.isPrimary || e.button !== 0) return;
    this.aim(e);
    const item = this.pick();
    if (!item) return;
    e.stopPropagation();
    e.preventDefault();
    const at = item.object.position.clone();
    const hit = this.hitPlane(at.y);
    const grab = hit ? at.clone().sub(hit) : new THREE.Vector3();
    // 세워 둔 물건의 윗부분을 잡으면 바닥에서는 먼 곳을 가리키게 되므로 가까이 당긴다.
    grab.clampLength(0, item.radius + (item.height ?? 0));
    this.held = item;
    this.pointerId = e.pointerId;
    this.loose.set(item, { mode: 'held', from: at.clone(), at, grab, t: 0 });
    this.stage.setPointerCapture(e.pointerId);
    this.stage.classList.add('dragging');
  }

  private release(dropped: boolean) {
    const item = this.held;
    if (!item) return;
    this.held = null;
    this.stage.classList.remove('dragging');
    if (this.stage.hasPointerCapture(this.pointerId)) this.stage.releasePointerCapture(this.pointerId);
    this.pointerId = -1;

    const l = this.loose.get(item)!;
    if (dropped && this.overCenter(l) && this.onDrop(item)) {
      l.mode = 'placing';
      l.from.copy(l.at);
    } else {
      this.sendBack(l);
    }
  }

  private sendBack(l: Loose) {
    l.mode = 'back';
    l.from.copy(l.at);
    l.t = 0;
  }

  /** 들고 있는 부품은 떠 있어서 실제 위치와 화면에서 겹쳐 보이는 자리가 다르다. 둘 중 하나만 맞아도 된다. */
  private overCenter(l: Loose) {
    const hit = this.hitPlane(l.at.y);
    if (hit) l.at.set(hit.x + l.grab.x, l.at.y, hit.z + l.grab.z);
    const eye = this.camera.position;
    const k = clamp(eye.y / Math.max(eye.y - l.at.y, 0.01), 1, 10);
    const seenX = eye.x + (l.at.x - eye.x) * k;
    const seenZ = eye.z + (l.at.z - eye.z) * k;
    return Math.min(Math.hypot(l.at.x, l.at.z), Math.hypot(seenX, seenZ)) < DROP_RADIUS;
  }
}
