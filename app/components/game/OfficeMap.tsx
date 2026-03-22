"use client";

import React, { Suspense, useMemo, memo } from "react";
import { Plane, Html } from "@react-three/drei";
import * as THREE from "three";
import { OfficeFurniture, type FurniturePlacement } from "./OfficeFurniture";

// ============================================================
//  ROOM COORDINATES (top-down: -Z = up on screen)
//
//    DEFI(-14,-10) ---corr--- MEETING(0,0) ---corr--- NFT(14,-10)
//         |                       |                        |
//       corr                    corr                     corr
//         |                       |                        |
//    STAKING(-18,8)  ARCADE(-7,10) -- ROLLUP(4,10) -- MEMECOIN(15,10)
//         \________/
// ============================================================

// --- Meeting Room (center, blue, large) ---
const MEETING_ROOM: FurniturePlacement[] = [
  // Central table
  { category: "Tables", name: "Office_Table_White_1x1_01", position: [0, 0, 0], scale: 3, scaleY: 1 },
  // 8 chairs tight around the table (radius ~2.5 from center)
  { category: "Chairs", name: "Office_Chair_White_02", position: [2.5, 0, 0], rotation: [0, -Math.PI / 2, 0] },
  { category: "Chairs", name: "Office_Chair_White_02", position: [-2.5, 0, 0], rotation: [0, Math.PI / 2, 0] },
  { category: "Chairs", name: "Office_Chair_White_02", position: [0, 0, 2.5], rotation: [0, Math.PI, 0] },
  { category: "Chairs", name: "Office_Chair_White_02", position: [0, 0, -2.5] },
  { category: "Chairs", name: "Office_Chair_White_02", position: [2.3, 0, 2.3], rotation: [0, (-3 * Math.PI) / 4, 0] },
  { category: "Chairs", name: "Office_Chair_White_02", position: [-2.3, 0, 2.3], rotation: [0, (3 * Math.PI) / 4, 0] },
  { category: "Chairs", name: "Office_Chair_White_02", position: [2.3, 0, -2.3], rotation: [0, -Math.PI / 4, 0] },
  { category: "Chairs", name: "Office_Chair_White_02", position: [-2.3, 0, -2.3], rotation: [0, Math.PI / 4, 0] },
  // TVs mounted on octagon walls
  // North (top) wall
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_02", position: [0, 0.4, -10.3] },
  // Top-right diagonal
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_03", position: [7.3, 0.4, -7.3], rotation: [0, -Math.PI / 4, 0] },
  // Top-left diagonal
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_01", position: [-7.3, 0.4, -7.3], rotation: [0, Math.PI / 4, 0] },
  // Bottom-right diagonal
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_03", position: [7.3, 0.4, 7.3], rotation: [0, (-3 * Math.PI) / 4, 0] },
  // Bottom-left diagonal
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_01", position: [-7.3, 0.4, 7.3], rotation: [0, (3 * Math.PI) / 4, 0] },
  // Plants near the wall corners
  { category: "Misc", name: "Office_Misc_Plant_01", position: [-10, 0, -3] },
  { category: "Misc", name: "Office_Misc_Plant_02", position: [10, 0, -3] },
  { category: "Misc", name: "Office_Misc_Plant_03", position: [-10, 0, 3] },
  { category: "Misc", name: "Office_Misc_Plant_01", position: [10, 0, 3] },
  // Couches along the north (top) wall
  { category: "Chairs", name: "Office_Couch_Black_01", position: [-4, 0, -9.5] },
  { category: "Chairs", name: "Office_Couch_Black_02", position: [4, 0, -9.5] },
  { category: "Tables", name: "Office_Table_Coffee_02_White", position: [0, 0, -8.5] },
  // Couches along the south (bottom) wall
  { category: "Chairs", name: "Office_Couch_Black_01", position: [-4, 0, 9.5], rotation: [0, Math.PI, 0] },
  { category: "Chairs", name: "Office_Couch_Black_02", position: [4, 0, 9.5], rotation: [0, Math.PI, 0] },
];

// --- Defi Room / Jupiter (green-purple) ---
const DEFI_ROOM: FurniturePlacement[] = [
  // Workstation desks
  { category: "Tables", name: "Office_Table_White_3x1_01", position: [-2, 0, -2.5] },
  { category: "Tables", name: "Office_Table_White_3x1_02", position: [2, 0, -2.5] },
  // PCs (trading terminals) — on top of desks
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_01", position: [-3, 1.1, -2.5] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_02", position: [-1, 1.1, -2.5] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_01", position: [1, 1.1, -2.5] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_02", position: [3, 1.1, -2.5] },
  // Chairs at desks
  { category: "Chairs", name: "Office_Chair_Brown_03", position: [-3, 0, -1], rotation: [0, Math.PI, 0] },
  { category: "Chairs", name: "Office_Chair_Brown_04", position: [-1, 0, -1], rotation: [0, Math.PI, 0] },
  { category: "Chairs", name: "Office_Chair_Brown_03", position: [1, 0, -1], rotation: [0, Math.PI, 0] },
  { category: "Chairs", name: "Office_Chair_Brown_04", position: [3, 0, -1], rotation: [0, Math.PI, 0] },
  // Trading charts on walls (TVs)
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_01", position: [-3.5, 0.5, -6.2] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_03", position: [0, 0.5, -6.2] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_02", position: [3.5, 0.5, -6.2] },
  // Plants
  { category: "Misc", name: "Office_Misc_Plant_02", position: [-3.5, 0, 3] },
  { category: "Misc", name: "Office_Misc_Plant_03", position: [3.5, 0, 3] },
  // Coffee
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Machine_01", position: [3.5, 0, -3] },
];

// --- Staking Vault / Jito (teal-purple) ---
const STAKING_VAULT: FurniturePlacement[] = [
  // Cabinets (lockers/vault storage)
  { category: "Misc", name: "Office_Misc_Cabinet_01", position: [-2.5, 0, -2.5] },
  { category: "Misc", name: "Office_Misc_Cabinet_02", position: [-2.5, 0, -1] },
  { category: "Misc", name: "Office_Misc_Cabinet_01", position: [-2.5, 0, 0.5] },
  { category: "Misc", name: "Office_Misc_Cabinet_02", position: [-2.5, 0, 2] },
  // Validator computers
  { category: "Tables", name: "Office_Table_Brown_2x1_01", position: [1, 0, -2] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_01", position: [0.5, 1.1, -2] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_02", position: [1.5, 1.1, -2] },
  { category: "Chairs", name: "Office_Chair_Black_01", position: [1, 0, -0.5], rotation: [0, Math.PI, 0] },
  // Second workstation
  { category: "Tables", name: "Office_Table_Brown_2x1_02", position: [1, 0, 2] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_01", position: [1, 1.1, 2] },
  { category: "Chairs", name: "Office_Chair_Black_02", position: [1, 0, 3.2], rotation: [0, Math.PI, 0] },
];

// --- Arcade / PlaySolana (yellow) ---
const ARCADE: FurniturePlacement[] = [
  // Gaming TVs
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Stand_01", position: [-2.5, 0, -3] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Stand_02", position: [0, 0, -3] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Stand_03", position: [2.5, 0, -3] },
  // Game consoles
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Swotch_01", position: [-2.5, 0, -2] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Woo_01", position: [0, 0, -2] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Swotch_03", position: [2.5, 0, -2] },
  // Sofa
  { category: "Chairs", name: "Office_Couch_Brown_01", position: [-2, 0, 1], rotation: [0, Math.PI, 0] },
  { category: "Chairs", name: "Office_Couch_Brown_02", position: [2, 0, 1], rotation: [0, Math.PI, 0] },
  // Coffee table
  { category: "Tables", name: "Office_Table_Coffee_02_White", position: [0, 0, 1] },
  // Arcade machines (using PC stands as proxy)
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_GameQoob", position: [-3, 0, 3] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Woo_02", position: [3, 0, 3] },
];

// --- Memecoin Lab / pump.fun (red, chaotic) ---
const MEMECOIN_LAB: FurniturePlacement[] = [
  // Chaotic desk arrangement
  { category: "Tables", name: "Office_Table_Brown_1x1_01", position: [-2, 0, -2], rotation: [0, 0.3, 0] },
  { category: "Tables", name: "Office_Table_Brown_1x1_02", position: [1.5, 0, -1], rotation: [0, -0.5, 0] },
  { category: "Tables", name: "Office_Table_Coffee_01_Black", position: [0, 0, 1.5], rotation: [0, 0.7, 0] },
  // PCs scattered
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_01", position: [-2, 1.1, -2] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_02", position: [1.5, 1.1, -1] },
  // Trading charts / whiteboards (meme plans)
  { category: "Misc", name: "Office_Misc_Whiteboard_01", position: [-3.5, 0.5, -4.3] },
  { category: "Misc", name: "Office_Misc_Whiteboard_02", position: [3.5, 0.5, -4.3] },
  // Papers and chaos
  { category: "Misc", name: "Office_Misc_Papers", position: [-1, 0, -1.5] },
  { category: "Misc", name: "Office_Misc_Notepad", position: [2, 0, 0] },
  { category: "Misc", name: "Office_Misc_Notebook", position: [-2.5, 0, 1] },
  // Corkboard with meme ideas
  { category: "Misc", name: "Office_Misc_Wall_Corkboard_01", position: [-1.5, 0.8, 1], rotation: [-Math.PI / 2, 0, 0] },
  { category: "Misc", name: "Office_Misc_Wall_Corkboard_02", position: [1.5, 0.8, 1], rotation: [-Math.PI / 2, 0, 0] },
  // Chairs at random angles
  { category: "Chairs", name: "Office_Chair_Brown_01", position: [-1, 0, -0.5], rotation: [0, 0.8, 0] },
  { category: "Chairs", name: "Office_Chair_Brown_02", position: [2.5, 0, 1], rotation: [0, -1.2, 0] },
  // Trashcans (overflowing)
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Small_01", position: [3, 0, -3] },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Small_02", position: [-3, 0, 3] },
];

// --- NFT Gallery / Metaplex (orange-warm) ---
const NFT_GALLERY: FurniturePlacement[] = [
  // Art pieces on walls (picture frames)
  { category: "Misc", name: "Office_Misc_PictureFrame_01", position: [-3.5, 0, -3] },
  { category: "Misc", name: "Office_Misc_PictureFrame_02", position: [-3.5, 0, 0] },
  { category: "Misc", name: "Office_Misc_PictureFrame_01", position: [-3.5, 0, 3] },
  { category: "Misc", name: "Office_Misc_PictureFrame_02", position: [3.5, 0, -3] },
  { category: "Misc", name: "Office_Misc_PictureFrame_01", position: [3.5, 0, 0] },
  { category: "Misc", name: "Office_Misc_PictureFrame_02", position: [3.5, 0, 3] },
  { category: "Misc", name: "Office_Misc_PictureFrame_01", position: [0, 0, -3.5] },
  // Display tables (art pedestals)
  { category: "Tables", name: "Office_Table_Coffee_01_Black", position: [-1.5, 0, -1.5] },
  { category: "Tables", name: "Office_Table_Coffee_02_White", position: [1.5, 0, -1.5] },
  { category: "Tables", name: "Office_Table_Coffee_03_Brown", position: [0, 0, 1.5] },
  // Plants as decor
  { category: "Misc", name: "Office_Misc_Plant_01", position: [-3, 0, -3] },
  { category: "Misc", name: "Office_Misc_Plant_02", position: [3, 0, -3] },
  { category: "Misc", name: "Office_Misc_Plant_03", position: [0, 0, 3] },
  // TV with stand on display table
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Stand_01", position: [0, 0.4, 1.6] },
];

// --- Rollup Engine / MagicBlock (green, datacenter) ---
const ROLLUP_ENGINE: FurniturePlacement[] = [
  // Server cabinets (datacenter racks)
  { category: "Misc", name: "Office_Misc_Cabinet_01", position: [-3, 0, -2.5] },
  { category: "Misc", name: "Office_Misc_Cabinet_02", position: [-3, 0, -0.5] },
  { category: "Misc", name: "Office_Misc_Cabinet_01", position: [-3, 0, 1.5] },
  { category: "Misc", name: "Office_Misc_Cabinet_02", position: [3, 0, -2.5] },
  { category: "Misc", name: "Office_Misc_Cabinet_01", position: [3, 0, -0.5] },
  { category: "Misc", name: "Office_Misc_Cabinet_02", position: [3, 0, 1.5] },
  // Main terminal
  { category: "Tables", name: "Office_Table_White_2x1_01", position: [0, 0, 0] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_01", position: [-0.5, 1.1, 0] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_02", position: [0.5, 1.1, 0] },
  { category: "Chairs", name: "Office_Chair_Black_01", position: [0, 0, 1.5], rotation: [0, Math.PI, 0] },
  // Graphs on wall
  { category: "Misc", name: "Office_Misc_Wall_Graph", position: [4.3, 0.5, 0], rotation: [0, -Math.PI / 2, 0] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_02", position: [-3, 0.5, -4.3] },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_03", position: [3, 0.5, -4.3] },
  // Printer
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Printer", position: [3, 0, 3] },
];

// --- Room definitions ---

type RoomDef = {
  name: string;
  x: number;
  z: number;
  hw: number; // half-width
  hd: number; // half-depth
  floorColor: string;
  wallColor: string;
  labelColor: string;
  furniture: FurniturePlacement[];
  gapNorth?: boolean;
  gapSouth?: boolean;
  gapEast?: boolean;
  gapWest?: boolean;
  octagon?: boolean;
};

const ROOMS: RoomDef[] = [
  {
    name: "Meeting Room",
    x: 0, z: 0, hw: 12, hd: 12,
    floorColor: "#2a3a55", wallColor: "#1a2a40",
    labelColor: "#4a7aaa",
    furniture: MEETING_ROOM,
    gapWest: true, gapEast: true,
    gapSouth: true,
    octagon: true,
  },
  {
    name: "DeFi Room",
    x: -31.9, z: 0, hw: 7, hd: 7,
    floorColor: "#1a3a2a", wallColor: "#0d2a1a",
    labelColor: "#14F195",
    furniture: DEFI_ROOM,
    gapEast: true, gapSouth: true,
  },
  {
    name: "NFT Gallery",
    x: 31.9, z: 0, hw: 7, hd: 7,
    floorColor: "#4a3020", wallColor: "#3a2010",
    labelColor: "#FF9900",
    furniture: NFT_GALLERY,
    gapWest: true, gapSouth: true,
  },
  {
    name: "Staking Vault",
    x: -31.9, z: 22.7, hw: 5.25, hd: 5.25,
    floorColor: "#2a1a3a", wallColor: "#1a0d2a",
    labelColor: "#9932CC",
    furniture: STAKING_VAULT,
    gapNorth: true, gapEast: true,
  },
  {
    name: "Arcade",
    x: 0, z: 22.7, hw: 7, hd: 7,
    floorColor: "#4a4a1a", wallColor: "#3a3a0d",
    labelColor: "#FFD700",
    furniture: ARCADE,
    gapNorth: true, gapWest: true, gapEast: true,
  },
  {
    name: "Rollup Engine",
    x: -16.8, z: 31, hw: 5.25, hd: 5.25,
    floorColor: "#4a4a4a", wallColor: "#3a3a3a",
    labelColor: "#888888",
    furniture: ROLLUP_ENGINE,
    gapNorth: true,
  },
  {
    name: "Memecoin Lab",
    x: 31.9, z: 22.7, hw: 5.25, hd: 5.25,
    floorColor: "#4a1a1a", wallColor: "#3a0d0d",
    labelColor: "#FF2D78",
    furniture: MEMECOIN_LAB,
    gapWest: true, gapNorth: true,
  },
];

// --- Shared helpers ---

export function getPlayerRoom(x: number, z: number): string | null {
  for (const r of ROOMS) {
    if (Math.abs(x - r.x) <= r.hw && Math.abs(z - r.z) <= r.hd) {
      return r.name;
    }
  }
  return null; // In a corridor, not inside any room
}

// --- Components ---

const FurnitureItem = memo(({ item, roomOffset }: { item: FurniturePlacement; roomOffset: [number, number] }) => {
  return (
    <OfficeFurniture
      category={item.category}
      subcategory={item.subcategory}
      name={item.name}
      position={[
        item.position[0] + roomOffset[0],
        item.position[1],
        item.position[2] + roomOffset[1],
      ]}
      rotation={item.rotation}
      scale={item.scale}
      scaleY={item.scaleY}
    />
  );
});

const Wall = memo(({ position, size, color }: {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
}) => {
  return (
    <mesh position={position} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} />
    </mesh>
  );
});

const OctagonFloor = memo(({ x, z, radius, color, opacity }: { x: number; z: number; radius: number; color: string; opacity?: number }) => {
  const shape = useMemo(() => {
    const s = new THREE.Shape();
    // Octagon with flat sides on left/right (rotated 22.5°)
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4 + Math.PI / 8;
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      if (i === 0) s.moveTo(px, pz);
      else s.lineTo(px, pz);
    }
    s.closePath();
    return s;
  }, [radius]);

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[x, opacity ? 0.05 : 0, z]} receiveShadow>
      <shapeGeometry args={[shape]} />
      {opacity ? (
        <meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={opacity} />
      ) : (
        <meshStandardMaterial color={color} side={THREE.DoubleSide} />
      )}
    </mesh>
  );
});

const OctagonWalls = memo(({ x, z, radius, wallColor, gapWest, gapEast, gapSouth }: {
  x: number; z: number; radius: number; wallColor: string;
  gapWest?: boolean; gapEast?: boolean; gapSouth?: boolean;
}) => {
  const wallH = 2;
  const wallThick = 0.3;
  const gapHalf = 1.2; // half of doorway width

  // 8 wall segments, each connecting two octagon vertices
  const verts = useMemo(() => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4 + Math.PI / 8;
      pts.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
    }
    return pts;
  }, [radius]);

  const walls: React.ReactNode[] = [];

  for (let i = 0; i < 8; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % 8];
    const mx = (a[0] + b[0]) / 2 + x;
    const mz = (a[1] + b[1]) / 2 + z;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.sqrt(dx * dx + dz * dz);
    const angle = Math.atan2(dx, dz);

    const isGap = (i === 3 && gapWest) || (i === 7 && gapEast) || (i === 1 && gapSouth);

    if (isGap) {
      const halfLen = (len - gapHalf * 2) / 2;
      if (halfLen > 0.1) {
        const f = halfLen / len;
        const mx1 = a[0] + dx * (f / 2) + x;
        const mz1 = a[1] + dz * (f / 2) + z;
        walls.push(
          <mesh key={`wall-${i}-a`} position={[mx1, 1, mz1]} rotation={[0, angle, 0]} castShadow>
            <boxGeometry args={[wallThick, wallH, halfLen]} />
            <meshStandardMaterial color={wallColor} />
          </mesh>
        );
        const mx2 = a[0] + dx * (1 - f / 2) + x;
        const mz2 = a[1] + dz * (1 - f / 2) + z;
        walls.push(
          <mesh key={`wall-${i}-b`} position={[mx2, 1, mz2]} rotation={[0, angle, 0]} castShadow>
            <boxGeometry args={[wallThick, wallH, halfLen]} />
            <meshStandardMaterial color={wallColor} />
          </mesh>
        );
      }
    } else {
      walls.push(
        <mesh key={`wall-${i}`} position={[mx, 1, mz]} rotation={[0, angle, 0]} castShadow>
          <boxGeometry args={[wallThick, wallH, len]} />
          <meshStandardMaterial color={wallColor} />
        </mesh>
      );
    }
  }

  return <>{walls}</>;
});

const Room = memo(({ room, isActive }: { room: RoomDef; isActive: boolean }) => {
  const { x, z, hw, hd, floorColor, wallColor, name, labelColor } = room;
  const w = hw * 2;
  const d = hd * 2;
  const gapSize = 2;
  const wallH = 2;
  const wallThick = 0.3;
  const halfGap = gapSize / 2;
  const isLobby = name === "Meeting Room";

  return (
    <group>
      {/* Floor */}
      {room.octagon ? (
        <OctagonFloor x={x} z={z} radius={hw} color={floorColor} />
      ) : (
        <Plane args={[w, d]} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0, z]} receiveShadow>
          <meshStandardMaterial color={floorColor} />
        </Plane>
      )}

      {/* Walls */}
      {room.octagon ? (
        <OctagonWalls
          x={x} z={z} radius={hw} wallColor={wallColor}
          gapWest={room.gapWest} gapEast={room.gapEast} gapSouth={room.gapSouth}
        />
      ) : (<>
        {room.gapNorth ? (<>
          <Wall position={[x - hw / 2 - halfGap / 2, 1, z - hd]} size={[hw - halfGap, wallH, wallThick]} color={wallColor} />
          <Wall position={[x + hw / 2 + halfGap / 2, 1, z - hd]} size={[hw - halfGap, wallH, wallThick]} color={wallColor} />
        </>) : (
          <Wall position={[x, 1, z - hd]} size={[w, wallH, wallThick]} color={wallColor} />
        )}
        {room.gapSouth ? (<>
          <Wall position={[x - hw / 2 - halfGap / 2, 1, z + hd]} size={[hw - halfGap, wallH, wallThick]} color={wallColor} />
          <Wall position={[x + hw / 2 + halfGap / 2, 1, z + hd]} size={[hw - halfGap, wallH, wallThick]} color={wallColor} />
        </>) : (
          <Wall position={[x, 1, z + hd]} size={[w, wallH, wallThick]} color={wallColor} />
        )}
        {room.gapWest ? (<>
          <Wall position={[x - hw, 1, z - hd / 2 - halfGap / 2]} size={[wallThick, wallH, hd - halfGap]} color={wallColor} />
          <Wall position={[x - hw, 1, z + hd / 2 + halfGap / 2]} size={[wallThick, wallH, hd - halfGap]} color={wallColor} />
        </>) : (
          <Wall position={[x - hw, 1, z]} size={[wallThick, wallH, d]} color={wallColor} />
        )}
        {room.gapEast ? (<>
          <Wall position={[x + hw, 1, z - hd / 2 - halfGap / 2]} size={[wallThick, wallH, hd - halfGap]} color={wallColor} />
          <Wall position={[x + hw, 1, z + hd / 2 + halfGap / 2]} size={[wallThick, wallH, hd - halfGap]} color={wallColor} />
        </>) : (
          <Wall position={[x + hw, 1, z]} size={[wallThick, wallH, d]} color={wallColor} />
        )}
      </>)}

      {/* Room Label */}
      <Html position={[x, 2.5, z]} center>
        <div
          className="text-sm font-mono px-2 py-1 rounded select-none font-bold bg-black/80 border transition-colors duration-300"
          style={{
            color: isActive ? labelColor : "#555",
            borderColor: isActive ? labelColor : "#333",
            boxShadow: isActive ? `0 0 12px ${labelColor}` : "none",
          }}
        >
          {name}
        </div>
      </Html>

      {/* Dark overlay when not active */}
      {!isActive && !room.octagon && (
        <Plane args={[w, d]} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.05, z]}>
          <meshBasicMaterial color="#000000" transparent opacity={0.7} />
        </Plane>
      )}
      {!isActive && room.octagon && (
        <OctagonFloor x={x} z={z} radius={hw - 0.1} color="#000000" opacity={0.7} />
      )}

      {/* Interior details */}
      {isActive && (
        <>
          {isLobby && (
            <pointLight position={[x, 1.5, z]} intensity={0.8} color="#FF2D78" distance={8} />
          )}
          {room.furniture.map((item, i) => (
            <Suspense key={`${name}-furn-${i}`} fallback={null}>
              <FurnitureItem item={item} roomOffset={[x, z]} />
            </Suspense>
          ))}
        </>
      )}
    </group>
  );
});

// --- Corridor floor segments ---
type Corridor = { x: number; z: number; w: number; d: number };

const CORRIDORS: Corridor[] = [
  // Meeting ↔ Defi (left corridor)
  { x: -18, z: 0, w: 14.2, d: 3 },
  // Meeting ↔ NFT Gallery (right corridor)
  { x: 18, z: 0, w: 14.2, d: 3 },
  // Defi ↔ Staking Vault (vertical left)
  { x: -31.9, z: 12.2, w: 2.25, d: 10.65 },
  // Meeting ↔ Arcade (vertical south)
  { x: 0, z: 13.4, w: 3, d: 5 },
  // NFT ↔ Memecoin (vertical right)
  { x: 31.9, z: 12.2, w: 2.25, d: 10.65 },
  // Arcade ↔ Staking Vault (horizontal left)
  { x: -16.8, z: 22.7, w: 19.7, d: 2.25 },
  // Arcade ↔ Memecoin Lab (horizontal right)
  { x: 16.8, z: 22.7, w: 19.7, d: 2.25 },
  // Connector: Arcade↔Staking corridor down to Rollup Engine
  { x: -16.8, z: 24.7, w: 2.25, d: 2.3 },
];

type OfficeMapProps = {
  localPlayer: { x: number; z: number } | null;
  showAll?: boolean;
};

function isInCorridor(x: number, z: number, c: Corridor): boolean {
  const pad = 1.5;
  return Math.abs(x - c.x) <= c.w / 2 + pad && Math.abs(z - c.z) <= c.d / 2 + pad;
}

const CorridorSegment = memo(({ corridor, isActive, index }: { corridor: Corridor; isActive: boolean; index: number }) => {
  return (
    <group key={`corr-${index}`}>
      <Plane args={[corridor.w, corridor.d]} rotation={[-Math.PI / 2, 0, 0]} position={[corridor.x, 0.01, corridor.z]}>
        <meshStandardMaterial color="#2a2a2a" />
      </Plane>
      {!isActive && (
        <Plane args={[corridor.w, corridor.d]} rotation={[-Math.PI / 2, 0, 0]} position={[corridor.x, 0.02, corridor.z]}>
          <meshBasicMaterial color="#000000" transparent opacity={0.7} />
        </Plane>
      )}
    </group>
  );
});

export const OfficeMap = memo(({ localPlayer, showAll = false }: OfficeMapProps) => {
  const currentRoom = useMemo(() => {
    if (!localPlayer) return "Meeting Room";
    return getPlayerRoom(localPlayer.x, localPlayer.z);
  }, [localPlayer?.x, localPlayer?.z]);

  const inCorridor = localPlayer && currentRoom === null;

  return (
    <group>
      {/* Rooms */}
      {ROOMS.map((room) => (
        <Room
          key={room.name}
          room={room}
          isActive={
            showAll ||
            room.name === "Meeting Room" ||
            (currentRoom !== null && room.name === currentRoom)
          }
        />
      ))}

      {/* Corridor floors */}
      {CORRIDORS.map((c, i) => {
        const active = showAll || (inCorridor && localPlayer && isInCorridor(localPlayer.x, localPlayer.z, c));
        return (
          <CorridorSegment key={`corr-${i}`} corridor={c} isActive={!!active} index={i} />
        );
      })}
    </group>
  );
});
