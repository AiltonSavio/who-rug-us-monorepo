"use client";

import { useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import * as THREE from "three";

const OFFICE_BASE = "/assets/models/office";

type FurnitureProps = {
  category: string;
  subcategory?: string;
  name: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  scaleY?: number;
};

export function OfficeFurniture({
  category,
  subcategory,
  name,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  scaleY,
}: FurnitureProps) {
  const basePath = subcategory
    ? `${OFFICE_BASE}/${category}/${subcategory}`
    : `${OFFICE_BASE}/${category}`;

  // Load texture directly — MTLLoader.preload() is async and unreliable
  const texture = useLoader(THREE.TextureLoader, `${basePath}/${name}.png`);
  const obj = useLoader(OBJLoader, `${basePath}/${name}.obj`);

  const cloned = useMemo(() => {
    const clone = obj.clone(true);
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        // Apply the voxel palette texture directly
        child.material = new THREE.MeshStandardMaterial({
          map: texture,
          roughness: 0.8,
          metalness: 0.1,
        });
      }
    });
    return clone;
  }, [obj, texture]);

  const sy = scaleY ?? scale;

  return (
    <primitive
      object={cloned}
      position={position}
      rotation={rotation}
      scale={[scale, sy, scale]}
    />
  );
}

export type FurniturePlacement = {
  category: string;
  subcategory?: string;
  name: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  scaleY?: number;
};
