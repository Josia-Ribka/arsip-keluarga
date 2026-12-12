import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { HALF, WORLD_SIZE } from '../sim/data';
import type { World } from '../sim/world';
import { env } from './env';

const vert = /* glsl */ `
uniform float uTime; uniform float uWind;
varying vec3 vWorld;
#include <common>
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  float w = (0.06 + uWind * 0.18);
  wp.y += sin(wp.x * 0.12 + uTime * 0.9) * w + cos(wp.z * 0.1 + uTime * 0.7) * w;
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const frag = /* glsl */ `
uniform float uTime; uniform float uWind; uniform float uRain; uniform float uDay; uniform float uNight;
uniform vec3 uSunDir; uniform vec3 uLightColor; uniform vec3 uSky; uniform vec3 uHorizon;
uniform sampler2D uDepth;
varying vec3 vWorld;
#include <common>
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 uv = (vWorld.xz + ${HALF.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)};
  float depth = 14.0;
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) depth = texture2D(uDepth, uv).r * 14.0;
  // Wave normal from layered noise.
  float t = uTime;
  vec2 q = vWorld.xz;
  float s = 0.7 + uWind * 0.8;
  float n1 = noise(q * 0.25 + vec2(t * 0.35, t * 0.2));
  float n2 = noise(q * 0.6 - vec2(t * 0.5, -t * 0.3));
  float n3 = noise(q * 1.7 + vec2(t * 0.9, t * 0.6));
  vec3 n = normalize(vec3((n1 - 0.5) * s + (n3 - 0.5) * 0.35, 1.0, (n2 - 0.5) * s + (n3 - 0.5) * 0.35));
  // Rain ripples.
  if (uRain > 0.05) {
    vec2 cell = floor(q * 1.5);
    vec2 f = fract(q * 1.5) - 0.5;
    float ph = fract(t * 1.3 + hash(cell) * 10.0);
    float r = length(f) - ph * 0.5;
    n.xz += f * sin(r * 40.0) * (1.0 - ph) * uRain * 0.6;
    n = normalize(n);
  }
  vec3 viewDir = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(viewDir, n), 0.0), 4.0);
  vec3 shallow = vec3(0.24, 0.72, 0.68);
  vec3 deep = vec3(0.03, 0.2, 0.36);
  float dk = smoothstep(0.0, 9.0, depth);
  vec3 col = mix(shallow, deep, dk);
  col *= 0.25 + 0.75 * uDay;
  col += uHorizon * 0.06;
  vec3 refl = mix(uHorizon, uSky, 0.4);
  col = mix(col, refl, clamp(fres * 0.85 + 0.08, 0.0, 1.0));
  vec3 h = normalize(uSunDir + viewDir);
  float spec = pow(max(dot(n, h), 0.0), 220.0) * 2.5 + pow(max(dot(n, h), 0.0), 30.0) * 0.12;
  col += uLightColor * spec * (0.25 + 0.75 * uDay);
  // Shoreline foam.
  float foamBand = smoothstep(1.1, 0.0, depth);
  float foamNoise = noise(q * 0.9 + vec2(t * 0.25, -t * 0.2));
  float waves = 0.5 + 0.5 * sin(depth * 8.0 - t * 2.2 + foamNoise * 4.0);
  float foam = foamBand * smoothstep(0.35, 0.8, waves * foamNoise + foamBand * 0.4);
  col = mix(col, vec3(0.92, 0.96, 1.0) * (0.35 + 0.65 * uDay), foam * 0.85);
  float alpha = mix(0.45, 0.94, smoothstep(0.0, 3.0, depth));
  alpha = max(alpha, foam);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function Water({ world }: { world: World }) {
  const depthTex = useMemo(() => {
    const res = 256;
    const data = new Uint8Array(res * res);
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const x = (i / (res - 1)) * WORLD_SIZE - HALF;
        const z = (j / (res - 1)) * WORLD_SIZE - HALF;
        const h = world.terrain.heightAt(x, z);
        data[j * res + i] = Math.max(0, Math.min(255, (-h / 14) * 255));
      }
    }
    const t = new THREE.DataTexture(data, res, res, THREE.RedFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }, [world]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        transparent: true,
        fog: true,
        depthWrite: false,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uTime: { value: 0 },
            uWind: { value: 0.2 },
            uRain: { value: 0 },
            uDay: { value: 1 },
            uNight: { value: 0 },
            uSunDir: { value: new THREE.Vector3() },
            uLightColor: { value: new THREE.Color() },
            uSky: { value: new THREE.Color() },
            uHorizon: { value: new THREE.Color() },
            uDepth: { value: null },
          },
        ]),
      }),
    [],
  );
  mat.uniforms.uDepth.value = depthTex;

  useFrame(() => {
    const u = mat.uniforms;
    u.uTime.value = env.time;
    u.uWind.value = env.wind;
    u.uRain.value = env.rain;
    u.uDay.value = Math.max(0.15, env.daylight * (1 - env.cloudiness * 0.4)) + env.lightning;
    u.uNight.value = env.night;
    u.uSunDir.value.copy(env.lightDir);
    u.uLightColor.value.copy(env.lightColor).multiplyScalar(Math.min(1.5, env.lightIntensity / 2));
    u.uSky.value.copy(env.skyTop);
    u.uHorizon.value.copy(env.skyHorizon);
  });

  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]} material={mat} renderOrder={1}>
      <planeGeometry args={[1600, 1600, 160, 160]} />
    </mesh>
  );
}
