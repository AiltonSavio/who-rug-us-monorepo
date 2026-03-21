"use client";

import { Suspense, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { OfficeMap } from "../../components/game/OfficeMap";

export default function MapViewerPage() {
  const [topDown, setTopDown] = useState(false);

  return (
    <div className="h-screen bg-[#0A0E1A] flex flex-col overflow-hidden">
      <div className="p-3 text-center border-b border-gray-800 shrink-0 flex items-center justify-between px-6">
        <h1 className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#14F195] to-[#00D4FF]">
          MAP VIEWER
        </h1>
        <button
          onClick={() => setTopDown((v) => !v)}
          className={`px-3 py-1 rounded text-xs font-bold transition-all ${
            topDown
              ? "bg-[#14F195] text-black"
              : "bg-gray-800 text-gray-300 hover:bg-gray-700 border border-gray-700"
          }`}
        >
          {topDown ? "Top-Down" : "3D View"}
        </button>
      </div>

      <div className="flex-1 min-h-0">
        <Canvas
          shadows={{ type: THREE.PCFShadowMap }}
          camera={{
            position: topDown ? [0, 45, 0.1] : [0, 30, 35],
            fov: 50,
          }}
        >
          <ambientLight intensity={0.8} />
          <directionalLight 
            position={[10, 20, 10]} 
            castShadow 
            intensity={1.5}
            shadow-camera-left={-50}
            shadow-camera-right={50}
            shadow-camera-top={50}
            shadow-camera-bottom={-50}
            shadow-camera-far={100}
            shadow-mapSize-width={2048}
            shadow-mapSize-height={2048}
          />
          <directionalLight position={[-10, 15, -10]} intensity={0.5} />

          <Suspense fallback={null}>
            <OfficeMap localPlayer={null} showAll />
          </Suspense>

          <OrbitControls
            enablePan
            minDistance={5}
            maxDistance={80}
            minPolarAngle={0}
            maxPolarAngle={Math.PI / 2}
            target={[0, 0, 2]}
          />
        </Canvas>
      </div>
    </div>
  );
}
