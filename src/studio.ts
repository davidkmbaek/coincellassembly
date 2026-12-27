import * as THREE from 'three';

/**
 * three.js는 환경 반사를 무한히 먼 것으로 계산해 평평한 금속면이 한 가지 색으로 보인다.
 * 조명이 ROOM_RADIUS(mm) 거리에 있는 것처럼 반사 방향을 보정해 면 위에 명암이 흐르게 한다.
 * 재질을 처음 그리기 전에 한 번 호출해야 한다.
 */
const ROOM_RADIUS = 75;
export function useNearbyReflections() {
  const line = 'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );';
  const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment;
  if (!chunk.includes(line)) {
    console.warn('three.js 셰이더가 바뀌어 근거리 반사 보정을 적용하지 못했습니다.');
    return;
  }
  THREE.ShaderChunk.envmap_physical_pars_fragment = chunk.replace(line, `${line}
    vec3 surfacePosition = cameraPosition - transformDirectionByInverseViewMatrix( vViewPosition, viewMatrix ) * length( vViewPosition );
    reflectVec = normalize( reflectVec * ${ROOM_RADIUS.toFixed(1)} + surfacePosition );`);
}

/**
 * 금속에 비칠 촬영 스튜디오. 금속의 인상은 대부분 여기서 정해진다.
 * 어두운 방에 큰 소프트박스와 좁은 띠 조명을 두어 밝고 어두운 대비를 만든다.
 */
export function createStudio(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  room.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(100, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying vec3 d;
          void main(){
            float y = normalize(d).y;
            vec3 floorColor = vec3(.13, .145, .14);
            vec3 wall = mix(vec3(.2, .21, .22), vec3(.36, .375, .39), smoothstep(.0, .9, y));
            gl_FragColor = vec4(mix(floorColor, wall, smoothstep(-.06, .06, y)), 1.);
          }`,
      }),
    ),
  );

  /** 가운데가 밝고 가장자리로 갈수록 어두워지는 조명판 */
  const panel = (
    direction: [number, number, number], width: number, height: number, power: number, tint = 0xffffff,
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        uniforms: { color: { value: new THREE.Color(tint).multiplyScalar(power) } },
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying vec2 u; uniform vec3 color;
          void main(){
            vec2 e = smoothstep(0., .16, u) * smoothstep(0., .16, 1. - u);
            float glow = mix(.55, 1., 1. - smoothstep(0., .7, distance(u, vec2(.5))));
            gl_FragColor = vec4(color * glow, e.x * e.y);
          }`,
      }),
    );
    mesh.position.set(...direction).normalize().multiplyScalar(60);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel([-0.7, 1, 0.25], 62, 46, 4.2, 0xfffaf2); // 주광
  panel([0.35, 0.95, -1], 78, 34, 1.75, 0xf3f7ff); // 뒤쪽: 윗면에 번지는 빛
  panel([1, 0.35, 0.35], 12, 60, 6, 0xf2f7ff); // 오른쪽 띠
  panel([-1, 0.25, -0.5], 9, 55, 5); // 왼쪽 띠
  panel([0.1, 0.22, 1], 80, 9, 2.2); // 앞쪽 낮은 띠: 옆면 윤곽

  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(room, 0, 0.1, 200, { size: 512 }).texture;
  pmrem.dispose();
  return env;
}
