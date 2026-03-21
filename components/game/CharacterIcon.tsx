"use client";

import { Suspense, useMemo } from "react";
import { Canvas, useLoader, useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import * as THREE from "three";
import { useRef, useEffect } from "react";
import { CharacterModelId } from "./CharacterModel";

const CHARACTER_BASE = "/assets/models/characters";
const CHARACTER_TEXTURE = "/assets/models/characters/Textures/colormap.png";

function CharacterPreview({ modelId }: { modelId: string }) {
  const gltf = useGLTF(`${CHARACTER_BASE}/${modelId}.glb`);
  const texture = useLoader(THREE.TextureLoader, CHARACTER_TEXTURE);
  const ref = useRef<THREE.Group>(null);

  const scene = useMemo(() => {
    const clone = cloneSkeleton(gltf.scene);
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.7,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.material = mat;
      }
    });
    return clone;
  }, [gltf, texture]);

  return (
    <group ref={ref}>
      <primitive object={scene} scale={2} position={[0, -1.0, 0]} />
    </group>
  );
}

type CharacterIconProps = {
  modelId: CharacterModelId;
  color: string;
  size?: number;
  dead?: boolean;
  voted?: boolean;
  name?: string;
};

export function CharacterIcon({
  modelId,
  color,
  size = 48,
  dead = false,
  voted = false,
  name,
}: CharacterIconProps) {
  return (
    <div
      className="relative flex-shrink-0"
      style={{ width: size, height: size }}
      title={name}
    >
      {/* 3D character canvas */}
      <div className={`absolute inset-0 rounded-full overflow-hidden ${dead ? "opacity-30 grayscale" : ""}`}>
        <Canvas
          camera={{ position: [0, 0.15, 2.2], fov: 30 }}
          resize={{ scroll: false, debounce: { scroll: 0, resize: 0 } }}
          gl={{ alpha: true, antialias: true }}
          style={{ background: "transparent" }}
        >
          <ambientLight intensity={1.2} />
          <directionalLight position={[2, 3, 2]} intensity={1} />
          <Suspense fallback={null}>
            <CharacterPreview modelId={modelId} />
          </Suspense>
        </Canvas>
      </div>
      {/* Dead X overlay */}
      {/* Colored outline ring — on top of character */}
      <div
        className={`absolute inset-0 rounded-full pointer-events-none ${dead ? "opacity-30 grayscale" : ""}`}
        style={{
          borderWidth: 3,
          borderStyle: "solid",
          borderColor: color,
          boxShadow: dead ? "none" : `0 0 8px ${color}50`,
          zIndex: 10,
        }}
      />
      {dead && (
        <span className="absolute inset-0 flex items-center justify-center text-red-500 font-bold" style={{ fontSize: size * 0.6 }}>
          X
        </span>
      )}
      {/* Voted badge */}
      {voted && (
        <span className="absolute -bottom-1 -right-1 bg-[#14F195] text-black text-[8px] px-1 py-0.5 rounded-full border border-black font-bold">
          ✓
        </span>
      )}
    </div>
  );
}
