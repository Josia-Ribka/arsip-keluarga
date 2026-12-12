import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { HALF, WORLD_SIZE } from '../sim/data';
import { RNG, smoothstep } from '../sim/rng';
import type { World } from '../sim/world';
import { env } from './env';

const C = (hex: string) => new THREE.Color(hex);
const SAND_WET = C('#b8a376');
const SAND = C('#e2d1a0');
const GRASS_A = C('#86b94e');
const GRASS_B = C('#5d9a37');
const FOREST = C('#3f7330');
const DIRT = C('#8b7652');
const ROCK = C('#8c877e');
const ROCK_DARK = C('#6b675f');
const SNOW = C('#f2f5f8');
const SEABED = C('#9c8c62');

export function buildTerrainGeometry(world: World) {
  const T = world.terrain;
  const res = T.res;
  const pos = new Float32Array(res * res * 3);
  const col = new Float32Array(res * res * 3);
  const grass = new Float32Array(res * res);
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const k = j * res + i;
      pos[k * 3] = i - HALF;
      pos[k * 3 + 1] = T.heights[k];
      pos[k * 3 + 2] = j - HALF;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < res - 1; j++) {
    for (let i = 0; i < res - 1; i++) {
      const a = j * res + i, b = a + 1, c = a + res, d = c + 1;
      if ((i + j) % 2 === 0) idx.push(a, c, b, b, c, d);
      else idx.push(a, c, d, a, d, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const rng = new RNG(world.state.seed ^ 0x77);
  const noise = createNoise2D(() => rng.next());
  const c = new THREE.Color();
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const k = j * res + i;
      const h = T.heights[k];
      const x = i - HALF, z = j - HALF;
      const ny = nrm.getY(k);
      const n = noise(x * 0.06, z * 0.06) * 0.5 + 0.5;
      const n2 = noise(x * 0.18 + 30, z * 0.18) * 0.5 + 0.5;
      const forest = T.forest[k];
      const m = T.mountain[k];
      let g = 0;
      if (h < -0.2) {
        c.copy(SEABED).lerp(SAND_WET, smoothstep(-4, -0.2, h));
      } else if (h < 1.0) {
        c.copy(SAND_WET).lerp(SAND, smoothstep(-0.2, 0.6, h));
      } else {
        c.copy(GRASS_A).lerp(GRASS_B, n);
        c.lerp(FOREST, forest * 0.75);
        g = 1;
        const sandBlend = 1 - smoothstep(1.0, 1.9, h);
        c.lerp(SAND, sandBlend);
        g *= 1 - sandBlend;
        // Rocky slopes and mountains.
        const rocky = Math.max(smoothstep(0.86, 0.7, ny), smoothstep(10, 15, h) * (0.4 + m * 0.6));
        if (rocky > 0) {
          c.lerp(n2 > 0.5 ? ROCK : ROCK_DARK, rocky);
          g *= 1 - rocky;
        }
        if (h > 19) {
          const sn = smoothstep(19, 23, h + n2 * 2) * smoothstep(0.5, 0.75, ny);
          c.lerp(SNOW, sn);
          g *= 1 - sn;
        }
        // Speckles of dirt for texture.
        if (n2 > 0.82 && g > 0.5) c.lerp(DIRT, 0.25);
      }
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
      grass[k] = g;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aGrass', new THREE.BufferAttribute(grass, 1));
  geo.computeBoundingSphere();
  return geo;
}

export function makeTerrainMaterial(trafficTex: THREE.Texture) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
  const uniforms = {
    uSnow: { value: 0 },
    uAutumn: { value: 0 },
    uSpring: { value: 0 },
    uWet: { value: 0 },
    uTraffic: { value: trafficTex },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGrass;\nvarying float vGrass;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrass = aGrass;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uSnow; uniform float uAutumn; uniform float uSpring; uniform float uWet; uniform sampler2D uTraffic;\nvarying float vGrass;\nvarying vec3 vWPos;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 c = diffuseColor.rgb;
          c = mix(c, c * vec3(1.32, 0.98, 0.5), uAutumn * vGrass * 0.85);
          c = mix(c, c * vec3(0.94, 1.1, 0.86), uSpring * vGrass);
          float tr = texture2D(uTraffic, (vWPos.xz + ${HALF.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)}).r;
          float path = smoothstep(0.08, 0.55, tr) * smoothstep(0.6, 1.2, vWPos.y);
          c = mix(c, vec3(0.56, 0.46, 0.33), path * 0.8);
          diffuseColor.rgb = c;
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float up = dot(normal, upV);
          float snowAmt = uSnow * smoothstep(0.62, 0.9, up) * smoothstep(0.3, 1.2, vWPos.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.99), snowAmt);
          diffuseColor.rgb *= 1.0 - uWet * 0.22 * (1.0 - snowAmt);
        }`,
      );
  };
  return { mat, uniforms };
}

export function Terrain({ world, onGroundClick }: { world: World; onGroundClick?: (p: THREE.Vector3) => void }) {
  const geo = useMemo(() => buildTerrainGeometry(world), [world]);
  const trafficData = useMemo(() => new Uint8Array(WORLD_SIZE * WORLD_SIZE), []);
  const trafficTex = useMemo(() => {
    const t = new THREE.DataTexture(trafficData, WORLD_SIZE, WORLD_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }, [trafficData]);
  const { mat, uniforms } = useMemo(() => makeTerrainMaterial(trafficTex), [trafficTex]);
  const seabed = useMemo(() => {
    const g = new THREE.RingGeometry(WORLD_SIZE * 0.68, 1400, 48, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);

  let lastTraffic = -1;
  useFrame(() => {
    uniforms.uSnow.value = env.snowCover;
    uniforms.uAutumn.value = env.autumn;
    uniforms.uSpring.value = env.spring;
    uniforms.uWet.value += ((env.rain > 0.3 ? 1 : 0) - uniforms.uWet.value) * 0.01;
    mat.roughness = 0.95 - uniforms.uWet.value * 0.35;
    if (world.trafficVersion !== lastTraffic) {
      lastTraffic = world.trafficVersion;
      const src = world.traffic;
      for (let i = 0; i < src.length; i++) trafficData[i] = Math.min(255, src[i] * 5);
      trafficTex.needsUpdate = true;
    }
  });

  return (
    <>
      <mesh
        geometry={geo}
        material={mat}
        receiveShadow
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (e.delta < 4) onGroundClick?.(e.point);
        }}
      />
      <mesh geometry={seabed} position={[0, -11, 0]}>
        <meshStandardMaterial color="#6f6448" roughness={1} />
      </mesh>
    </>
  );
}
