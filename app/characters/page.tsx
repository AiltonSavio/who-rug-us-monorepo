"use client";

import { Suspense, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, Html } from "@react-three/drei";
import { useGLTF } from "@react-three/drei";
import { useLoader } from "@react-three/fiber";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import * as THREE from "three";
import { useMemo, useEffect, useRef } from "react";

const CHARACTER_BASE = "/assets/models/characters";
const CHARACTER_TEXTURE = "/assets/models/characters/Textures/colormap.png";

const CHARACTERS = [
  { id: "character-female-a", label: "Female A" },
  { id: "character-female-b", label: "Female B" },
  { id: "character-female-c", label: "Female C" },
  { id: "character-female-d", label: "Female D" },
  { id: "character-female-e", label: "Female E" },
  { id: "character-female-f", label: "Female F" },
  { id: "character-male-a", label: "Male A" },
  { id: "character-male-b", label: "Male B" },
  { id: "character-male-c", label: "Male C" },
  { id: "character-male-d", label: "Male D" },
  { id: "character-male-e", label: "Male E" },
  { id: "character-male-f", label: "Male F" },
];

function CharacterPreview({ modelId, label, position, selected, onSelect }: {
  modelId: string;
  label: string;
  position: [number, number, number];
  selected: boolean;
  onSelect: () => void;
}) {
  const gltf = useGLTF(`${CHARACTER_BASE}/${modelId}.glb`);
  const texture = useLoader(THREE.TextureLoader, CHARACTER_TEXTURE);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);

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
        child.castShadow = true;
        child.receiveShadow = true;
        child.material = mat;
      }
    });

    const mixer = new THREE.AnimationMixer(clone);
    mixerRef.current = mixer;
    const idle = gltf.animations.find((c) => c.name === "idle");
    if (idle) mixer.clipAction(idle).play();

    return clone;
  }, [gltf, texture]);

  useEffect(() => {
    const mixer = mixerRef.current;
    if (!mixer) return;
    let raf: number;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      mixer.update((now - last) / 1000);
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <group position={position}>
      <primitive object={scene} scale={2.5} />
      {/* Selection ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <ringGeometry args={[0.6, 0.8, 32]} />
        <meshBasicMaterial
          color={selected ? "#14F195" : "#444"}
          transparent
          opacity={selected ? 0.9 : 0.3}
        />
      </mesh>
      {/* Label */}
      <Html position={[0, -0.3, 0]} center>
        <button
          onClick={onSelect}
          className={`px-3 py-1 rounded text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            selected
              ? "bg-[#14F195] text-black shadow-[0_0_10px_#14F195]"
              : "bg-black/70 text-white border border-gray-600 hover:border-white"
          }`}
        >
          {label}
        </button>
      </Html>
    </group>
  );
}

export default function CharacterPickerPage() {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else if (next.size < 5) {
        next.add(id);
      }
      return next;
    });
  };

  // Arrange in 2 rows of 6
  const positions: [number, number, number][] = CHARACTERS.map((_, i) => {
    const row = Math.floor(i / 6);
    const col = i % 6;
    return [(col - 2.5) * 2.2, 0, row * 3];
  });

  return (
    <div className="min-h-screen bg-[#0A0E1A] flex flex-col">
      {/* Header */}
      <div className="p-6 text-center">
        <h1 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#14F195] to-[#00D4FF]">
          CHARACTER SELECT
        </h1>
        <p className="text-gray-400 mt-2 font-mono">
          Pick 5 characters ({selected.size}/5 selected)
        </p>
        {selected.size > 0 && (
          <p className="text-[#14F195] mt-2 font-mono text-sm">
            Selected: {Array.from(selected).map((id) => CHARACTERS.find((c) => c.id === id)?.label).join(", ")}
          </p>
        )}
      </div>

      {/* 3D Viewer */}
      <div className="flex-1" style={{ minHeight: "600px" }}>
        <Canvas
          shadows={{ type: THREE.PCFShadowMap }}
          camera={{ position: [0, 5, 8], fov: 45 }}
        >
          <ambientLight intensity={0.8} />
          <directionalLight 
            position={[5, 10, 5]} 
            castShadow 
            intensity={1.5}
            shadow-camera-left={-12}
            shadow-camera-right={12}
            shadow-camera-top={10}
            shadow-camera-bottom={-10}
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
          />
          <directionalLight position={[-5, 8, -5]} intensity={0.4} />

          {/* Ground */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[20, 10]} />
            <meshStandardMaterial color="#1a2636" />
          </mesh>

          {CHARACTERS.map((char, i) => (
            <Suspense key={char.id} fallback={null}>
              <CharacterPreview
                modelId={char.id}
                label={char.label}
                position={positions[i]}
                selected={selected.has(char.id)}
                onSelect={() => toggle(char.id)}
              />
            </Suspense>
          ))}

          <OrbitControls
            enablePan={false}
            minDistance={5}
            maxDistance={15}
            minPolarAngle={0.3}
            maxPolarAngle={Math.PI / 2.2}
            target={[0, 0.5, 1]}
          />
        </Canvas>
      </div>
    </div>
  );
}
