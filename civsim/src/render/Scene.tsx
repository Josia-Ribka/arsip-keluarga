import { Canvas, useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, N8AO, SMAA, Vignette } from '@react-three/postprocessing';
import { Suspense, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { host } from '../simHost';
import { useUI } from '../store';
import { Buildings } from './Buildings';
import { CameraRig } from './CameraRig';
import { Characters } from './Characters';
import { Environment } from './Environment';
import { CameraBridge, SelectionMarkers } from './Overlays';
import { Terrain } from './Terrain';
import { Vegetation } from './Vegetation';
import { Water } from './Water';
import { WeatherFX } from './WeatherFX';

/** Advances the simulation from the render loop so sim and visuals stay in lockstep. */
function SimDriver() {
  useFrame((_, dt) => host.step(Math.min(dt, 0.1)), -1);
  return null;
}

function Effects() {
  const quality = useUI((s) => s.quality);
  if (quality === 'low') return null;
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      {quality === 'high' ? <N8AO aoRadius={2.2} intensity={2.2} distanceFalloff={0.6} halfRes /> : <></>}
      <Bloom mipmapBlur intensity={0.55} luminanceThreshold={0.88} luminanceSmoothing={0.2} />
      <Vignette offset={0.28} darkness={0.55} />
      <SMAA />
    </EffectComposer>
  );
}

function World3D() {
  // Remount the whole scene when the World object is replaced (new world / import).
  const wv = useSyncExternalStore(host.subscribe, () => host.worldVersion);
  const world = host.world;
  return (
    <group key={wv}>
      <Environment />
      <Terrain world={world} onGroundClick={() => useUI.getState().select(null)} />
      <Water world={world} />
      <Vegetation world={world} />
      <Buildings world={world} />
      <Characters world={world} />
      <WeatherFX world={world} />
      <SelectionMarkers world={world} />
      <CameraRig world={world} />
    </group>
  );
}

export function Scene() {
  const quality = useUI((s) => s.quality);
  const dpr: [number, number] = quality === 'high' ? [1, 2] : quality === 'medium' ? [1, 1.5] : [0.75, 1];
  return (
    <Canvas
      shadows={quality !== 'low' ? 'soft' : false}
      dpr={dpr}
      camera={{ fov: 48, near: 0.4, far: 2000, position: [38, 34, 46] }}
      gl={{ antialias: quality === 'low', powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.0 }}
      onPointerMissed={(e) => {
        if (e.type === 'click') useUI.getState().select(null);
      }}
    >
      <SimDriver />
      <CameraBridge />
      <Suspense fallback={null}>
        <World3D />
        <Effects />
      </Suspense>
    </Canvas>
  );
}
