import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Uniforms shared by every wind/snow-aware material; updated once per frame. */
export const sharedUniforms = {
  uTime: { value: 0 },
  uWind: { value: 0.2 },
  uSnow: { value: 0 },
  uNight: { value: 0 },
};

export function makeFoliageMaterial(params: THREE.MeshStandardMaterialParameters & { sway?: number; snow?: boolean } = {}) {
  const { sway = 1, snow = true, ...rest } = params;
  const mat = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.85, metalness: 0, ...rest });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uWind = sharedUniforms.uWind;
    shader.uniforms.uSnow = sharedUniforms.uSnow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #else
            vec3 ip = vec3(0.0);
          #endif
          float h = max(0.0, transformed.y - 0.6);
          float ph = uTime * (1.3 + uWind * 1.6) + ip.x * 0.31 + ip.z * 0.17;
          float amp = (0.025 + uWind * 0.11) * ${sway.toFixed(2)};
          transformed.x += sin(ph) * amp * h;
          transformed.z += cos(ph * 0.83) * amp * 0.6 * h;
        }`,
      );
    if (snow) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSnow;')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
            float s = uSnow * smoothstep(0.35, 0.8, dot(normal, upV));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.99), s);
          }`,
        );
    }
  };
  mat.customProgramCacheKey = () => `foliage-${sway}-${snow}`;
  return mat;
}

export function makeSnowyMaterial(params: THREE.MeshStandardMaterialParameters = {}) {
  return makeFoliageMaterial({ ...params, sway: 0 });
}

const std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  makeSnowyMaterial({ color, roughness: 0.9, ...extra });

/** Shared building materials (one instance each keeps draw state changes low). */
export const M = {
  wood: std('#9a6a42'),
  darkWood: std('#5e3f28'),
  plank: std('#c39565'),
  log: std('#7a5233'),
  stone: std('#a19c92'),
  stoneDark: std('#7d786f'),
  plaster: std('#efe5d0'),
  roofRed: std('#a5452f'),
  roofThatch: std('#c9a352'),
  roofSlate: std('#55606e'),
  roofGreen: std('#4f7a4a'),
  roofBlue: std('#3f5f8f'),
  white: std('#f2efe8'),
  redPaint: std('#b8382c'),
  bronze: new THREE.MeshStandardMaterial({ color: '#b08d57', roughness: 0.35, metalness: 0.8, flatShading: true }),
  field: new THREE.MeshStandardMaterial({ color: '#6b4f33', roughness: 1, flatShading: true }),
  cloth: [std('#c23b3b'), std('#e0b030'), std('#3b7ac2'), std('#3fa060'), std('#d0d0d0')],
  window: new THREE.MeshStandardMaterial({ color: '#2a2a33', emissive: new THREE.Color('#ffb85c'), emissiveIntensity: 0, roughness: 0.4 }),
  windowLit: new THREE.MeshStandardMaterial({ color: '#2a2a33', emissive: new THREE.Color('#ffb85c'), emissiveIntensity: 0, roughness: 0.4 }),
  lamp: new THREE.MeshStandardMaterial({ color: '#ffe0a0', emissive: new THREE.Color('#ffb050'), emissiveIntensity: 0.5 }),
  fire: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0.35), transparent: true, opacity: 0.9, depthWrite: false }),
  fireCore: new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4, 1.4), transparent: true, opacity: 0.95, depthWrite: false }),
  beam: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.2, 1.5), transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  scaffold: std('#b48a5a'),
  ghost: new THREE.MeshStandardMaterial({ color: '#c8b48a', transparent: true, opacity: 0.25, depthWrite: false }),
};

// ---------------------------------------------------------------- geometry helpers

export function gableRoof(w: number, d: number, h: number, overhang = 0.35) {
  const x = w / 2 + overhang, z = d / 2 + overhang;
  const v = [
    // front slope
    -x, 0, z, x, 0, z, x, h, 0, -x, 0, z, x, h, 0, -x, h, 0,
    // back slope
    x, 0, -z, -x, 0, -z, -x, h, 0, x, 0, -z, -x, h, 0, x, h, 0,
    // gables
    -x, 0, -z, -x, 0, z, -x, h, 0,
    x, 0, z, x, 0, -z, x, h, 0,
    // underside
    -x, 0, z, -x, 0, -z, x, 0, -z, -x, 0, z, x, 0, -z, x, 0, z,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

export function coniferGeometry() {
  const parts = [
    new THREE.ConeGeometry(1.45, 2.3, 7).translate(0, 2.0, 0),
    new THREE.ConeGeometry(1.12, 2.0, 7).translate(0, 3.15, 0),
    new THREE.ConeGeometry(0.75, 1.6, 7).translate(0, 4.2, 0),
  ];
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

export function broadleafGeometry() {
  const parts = [
    new THREE.IcosahedronGeometry(1.45, 0).translate(0, 3.1, 0),
    new THREE.IcosahedronGeometry(1.05, 0).translate(0.85, 2.65, 0.3),
    new THREE.IcosahedronGeometry(0.95, 0).translate(-0.7, 2.85, -0.45),
    new THREE.IcosahedronGeometry(0.85, 0).translate(0.1, 3.9, 0.2),
  ];
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

export function rockGeometry(seed: number) {
  const g = new THREE.DodecahedronGeometry(1, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const map = new Map<string, number>();
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let f = map.get(key);
    if (f == null) {
      f = 0.75 + rnd() * 0.5;
      map.set(key, f);
    }
    p.setXYZ(i, p.getX(i) * f * 1.15, p.getY(i) * f * 0.75 + 0.45, p.getZ(i) * f);
  }
  g.computeVertexNormals();
  return g;
}

export function berryGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const pts = [[0.45, 0.85, 0.4], [-0.5, 0.7, 0.3], [0.1, 1.1, -0.45], [0.55, 0.6, -0.3], [-0.3, 1.05, 0.15], [-0.15, 0.55, 0.6]];
  for (const [x, y, z] of pts) parts.push(new THREE.IcosahedronGeometry(0.14, 0).translate(x, y, z));
  return mergeGeometries(parts)!;
}

export function grassTuft() {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const c = new THREE.ConeGeometry(0.07, 0.55 + k * 0.1, 3).translate(0, 0.28, 0);
    c.rotateZ((k - 1) * 0.35);
    c.rotateY(k * 2.1);
    parts.push(c.index ? c.toNonIndexed() : c);
  }
  return mergeGeometries(parts)!;
}
