import * as THREE from 'three';

/** 회전체를 축을 지나는 평면(z=0)으로 잘랐을 때의 단면. 축에서 시작하고 끝나는 단면은 좌우를 하나로 잇는다. */
export function sectionGeometry(points: THREE.Vector2[], centerY = 0): THREE.BufferGeometry {
  const right = points.map((p) => new THREE.Vector2(p.x, p.y - centerY));
  const left = right.map((p) => new THREE.Vector2(-p.x, p.y)).reverse();
  const solid = points[0].x < 1e-6;
  return new THREE.ShapeGeometry(
    solid ? new THREE.Shape([...right, ...left]) : [new THREE.Shape(right), new THREE.Shape(left)],
  );
}

/** 부품의 절단면. bent가 있으면 크림핑 정도에 따라 모양을 다시 만든다. */
export class SectionFace {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private crimp = 0;

  constructor(
    color: number,
    private readonly points: THREE.Vector2[],
    private readonly centerY: number,
    private readonly bent?: THREE.Vector2[],
  ) {
    this.mesh = new THREE.Mesh(
      sectionGeometry(points, centerY),
      new THREE.MeshStandardMaterial({ color, roughness: 0.75, envMapIntensity: 0.8 }),
    );
    this.mesh.visible = false;
  }

  setCrimp(amount: number) {
    if (!this.bent || amount === this.crimp) return;
    this.crimp = amount;
    this.mesh.geometry.dispose();
    this.mesh.geometry = sectionGeometry(
      this.points.map((p, i) => p.clone().lerp(this.bent![i], amount)),
      this.centerY,
    );
  }
}
