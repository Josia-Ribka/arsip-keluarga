import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { host } from '../simHost';
import { useUI } from '../store';
import { env, resetSnow, setSpeedGetter, updateEnv } from './env';

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // keep at far plane
}`;

const skyFrag = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGlow;
uniform vec3 uSunDir; uniform vec3 uMoonDir;
uniform float uNight; uniform float uCloud; uniform float uTime;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  float t = pow(clamp(y, 0.0, 1.0), 0.45);
  vec3 col = mix(uHorizon, uTop, t);
  if (y < 0.0) col = mix(uHorizon, uHorizon * 0.55, clamp(-y * 4.0, 0.0, 1.0));
  float sd = max(dot(d, uSunDir), 0.0);
  float glow = pow(sd, 6.0) * (1.0 - t) * 0.65 + pow(sd, 64.0) * 0.6;
  col += uGlow * glow * (1.0 - uCloud * 0.7);
  // Sun disc.
  col += vec3(1.0, 0.95, 0.85) * smoothstep(0.9992, 0.9997, sd) * 3.0 * (1.0 - uCloud);
  // Moon disc and halo.
  float md = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9993, 0.99965, md) * 1.6 + pow(md, 200.0) * 0.25) * uNight * (1.0 - uCloud);
  // Stars.
  if (y > 0.0) {
    vec3 cell = floor(d * 220.0);
    float h = hash(cell);
    float star = step(0.9965, h) * smoothstep(0.0, 0.25, y);
    float tw = 0.6 + 0.4 * sin(uTime * 2.0 + h * 50.0);
    col += vec3(star * tw) * uNight * (1.0 - uCloud) * 1.4;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function Environment() {
  const { scene } = useThree();
  const quality = useUI((s) => s.quality);
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const skyMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: skyVert,
        fragmentShader: skyFrag,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: new THREE.Color() },
          uHorizon: { value: new THREE.Color() },
          uGlow: { value: new THREE.Color() },
          uSunDir: { value: new THREE.Vector3() },
          uMoonDir: { value: new THREE.Vector3() },
          uNight: { value: 0 },
          uCloud: { value: 0 },
          uTime: { value: 0 },
        },
      }),
    [],
  );
  const fog = useMemo(() => new THREE.Fog('#a8d0f0', 120, 420), []);

  useEffect(() => {
    scene.fog = fog;
    scene.add(target);
    setSpeedGetter(() => (host.paused ? 0 : host.speed));
    resetSnow(host.world.season === 'winter' ? 0.55 : 0);
    return () => {
      scene.fog = null;
      scene.remove(target);
    };
  }, [scene, fog, target]);

  useFrame((state, dt) => {
    updateEnv(host.world, state.clock.elapsedTime, dt);
    const u = skyMat.uniforms;
    u.uTop.value.copy(env.skyTop);
    u.uHorizon.value.copy(env.skyHorizon);
    u.uGlow.value.copy(env.sunGlow);
    u.uSunDir.value.copy(env.sunDir);
    u.uMoonDir.value.copy(env.moonDir);
    u.uNight.value = env.night;
    u.uCloud.value = env.cloudiness;
    u.uTime.value = env.time;
    fog.color.copy(env.fogColor);
    fog.near = env.fogNear;
    fog.far = env.fogFar;
    // Shadow frustum follows what the camera is looking at.
    const controls = state.controls as unknown as { target?: THREE.Vector3 } | null;
    const focus = controls?.target ?? new THREE.Vector3();
    target.position.set(focus.x, 0, focus.z);
    if (sun.current) {
      sun.current.position.copy(target.position).addScaledVector(env.lightDir, 150);
      sun.current.color.copy(env.lightColor);
      sun.current.intensity = env.lightIntensity;
      sun.current.target = target;
    }
    if (hemi.current) {
      hemi.current.color.copy(env.hemiSky);
      hemi.current.groundColor.copy(env.hemiGround);
      hemi.current.intensity = env.hemiIntensity;
    }
  });

  const shadowSize = quality === 'high' ? 3072 : 1536;
  return (
    <>
      <mesh material={skyMat} renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[900, 32, 16]} />
      </mesh>
      <hemisphereLight ref={hemi} args={['#bcd8ff', '#5a4a32', 0.9]} />
      <directionalLight
        key={quality}
        ref={sun}
        castShadow={quality !== 'low'}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-75}
        shadow-camera-right={75}
        shadow-camera-top={75}
        shadow-camera-bottom={-75}
        shadow-camera-near={10}
        shadow-camera-far={340}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />
    </>
  );
}
