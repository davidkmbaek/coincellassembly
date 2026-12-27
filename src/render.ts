import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const MAX_SAMPLES = 64;

const vertexShader = `
  precision highp float;
  uniform mat4 modelViewMatrix, projectionMatrix;
  in vec3 position; in vec2 uv; out vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** i번째 표본의 고르게 퍼진 난수 두 개 (0~1) */
function spread(i: number): [number, number] {
  return [(0.5 + i * 0.7548776662466927) % 1, (0.5 + i * 0.5698402909980532) % 1];
}

/**
 * 움직이는 동안에는 한 장씩 그리고, 화면이 멈추면 조명과 픽셀 위치를 조금씩 바꿔 그린
 * 여러 장을 평균한다. 넓은 조명의 부드러운 그림자와 매끈한 경계선을 얻고, 다 모이면
 * 그리기를 멈춰 전력을 아낀다.
 */
export class StillRenderer {
  /** 화면 높이 중 장면을 맞출 위쪽 영역의 비율. 나머지 아래쪽은 배경이 이어진다. */
  private area = 1;
  private samples = 0;
  private readonly frame = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private readonly sum = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly add: FullScreenQuad;
  private readonly show: FullScreenQuad;
  private readonly addMaterial: THREE.RawShaderMaterial;
  private readonly lightHome: THREE.Vector3;
  private readonly lightX = new THREE.Vector3();
  private readonly lightY = new THREE.Vector3();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly light: THREE.DirectionalLight,
    private readonly lightRadius: number,
  ) {
    renderer.autoClear = true;
    this.lightHome = light.position.clone();
    this.lightX.crossVectors(this.lightHome, new THREE.Vector3(0, 1, 0)).normalize();
    this.lightY.crossVectors(this.lightX, this.lightHome).normalize();

    // 밝은 반사점의 경계도 매끈하도록 톤 매핑을 먼저 하고 평균한다.
    this.addMaterial = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { map: { value: this.frame.texture }, weight: { value: 1 }, toneMappingExposure: { value: 1 } },
      vertexShader,
      fragmentShader: `
        precision highp float;
        uniform sampler2D map; uniform float weight; in vec2 vUv; out vec4 color;
        #include <tonemapping_pars_fragment>
        void main() { color = vec4(ACESFilmicToneMapping(texture(map, vUv).rgb), weight); }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.add = new FullScreenQuad(this.addMaterial);
    this.show = new FullScreenQuad(
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { map: { value: this.sum.texture } },
        vertexShader,
        fragmentShader: `
          precision highp float;
          uniform sampler2D map; in vec2 vUv; out vec4 color;
          void main() {
            vec3 c = texture(map, vUv).rgb;
            c *= 1.0 - 0.28 * smoothstep(0.35, 0.95, distance(vUv, vec2(0.5)) * 1.25);
            c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
            // 완만한 명암에 띠가 생기지 않도록 아주 약한 잡음을 섞는다.
            float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            color = vec4(c + (n - 0.5) / 255.0, 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
      }),
    );
  }

  get exposure() {
    return this.addMaterial.uniforms.toneMappingExposure.value;
  }
  set exposure(value: number) {
    this.addMaterial.uniforms.toneMappingExposure.value = value;
  }

  resize(area = this.area) {
    this.area = area;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.frame.setSize(size.x, size.y);
    this.sum.setSize(size.x, size.y);
    this.samples = 0;
    this.aim();
  }

  /** 카메라의 화면을 위쪽 영역에 맞추고, 표본마다 1픽셀 안에서 조금씩 옮긴다. */
  private aim(dx = 0, dy = 0) {
    const { width, height } = this.frame;
    this.camera.setViewOffset(width, height * this.area, dx, dy, width, height);
  }

  /** changed: 지난번 이후 화면에 달라진 것이 있는지 */
  render(changed: boolean) {
    if (changed) this.samples = 0;
    if (this.samples >= MAX_SAMPLES) return;
    const { renderer, camera, light } = this;

    if (this.samples > 0) {
      const [a, b] = spread(this.samples);
      const r = Math.sqrt(a) * this.lightRadius;
      light.position
        .copy(this.lightHome)
        .addScaledVector(this.lightX, r * Math.cos(b * Math.PI * 2))
        .addScaledVector(this.lightY, r * Math.sin(b * Math.PI * 2));
      const [px, py] = spread(this.samples + 17);
      this.aim(px - 0.5, py - 0.5);
    } else {
      light.position.copy(this.lightHome);
    }

    renderer.setRenderTarget(this.frame);
    renderer.render(this.scene, camera);
    this.aim();

    this.samples++;
    this.addMaterial.uniforms.weight.value = 1 / this.samples;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.sum);
    this.add.render(renderer);
    renderer.setRenderTarget(null);
    this.show.render(renderer);
    renderer.autoClear = true;
  }
}
