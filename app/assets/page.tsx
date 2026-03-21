"use client";

import { Suspense, useState, useMemo } from "react";
import { Canvas, useLoader } from "@react-three/fiber";
import { OrbitControls, Html, Plane } from "@react-three/drei";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import * as THREE from "three";

const OFFICE_BASE = "/assets/models/office";

type AssetDef = { category: string; subcategory: string; name: string; label: string };

const ALL_ASSETS: AssetDef[] = [
  // Chairs
  { category: "Chairs", subcategory: "", name: "Office_Chair_Black_01", label: "Chair Black 01" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_Black_02", label: "Chair Black 02" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_Brown_01", label: "Chair Brown 01" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_Brown_02", label: "Chair Brown 02" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_Brown_03", label: "Chair Brown 03" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_Brown_04", label: "Chair Brown 04" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_White_01", label: "Chair White 01" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_White_02", label: "Chair White 02" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_White_03", label: "Chair White 03" },
  { category: "Chairs", subcategory: "", name: "Office_Chair_White_04", label: "Chair White 04" },
  { category: "Chairs", subcategory: "", name: "Office_Couch_Black_01", label: "Couch Black 01" },
  { category: "Chairs", subcategory: "", name: "Office_Couch_Black_02", label: "Couch Black 02" },
  { category: "Chairs", subcategory: "", name: "Office_Couch_Brown_01", label: "Couch Brown 01" },
  { category: "Chairs", subcategory: "", name: "Office_Couch_Brown_02", label: "Couch Brown 02" },
  { category: "Chairs", subcategory: "", name: "Office_Couch_White_01", label: "Couch White 01" },
  { category: "Chairs", subcategory: "", name: "Office_Couch_White_02", label: "Couch White 02" },
  // Tables
  { category: "Tables", subcategory: "", name: "Office_Table_Brown_1x1_01", label: "Table Brown 1x1 01" },
  { category: "Tables", subcategory: "", name: "Office_Table_Brown_1x1_02", label: "Table Brown 1x1 02" },
  { category: "Tables", subcategory: "", name: "Office_Table_Brown_2x1_01", label: "Table Brown 2x1 01" },
  { category: "Tables", subcategory: "", name: "Office_Table_Brown_2x1_02", label: "Table Brown 2x1 02" },
  { category: "Tables", subcategory: "", name: "Office_Table_Brown_2x2_01", label: "Table Brown 2x2 01" },
  { category: "Tables", subcategory: "", name: "Office_Table_Brown_2x2_02", label: "Table Brown 2x2 02" },
  { category: "Tables", subcategory: "", name: "Office_Table_Brown_3x1_01", label: "Table Brown 3x1 01" },
  { category: "Tables", subcategory: "", name: "Office_Table_Brown_3x1_02", label: "Table Brown 3x1 02" },
  { category: "Tables", subcategory: "", name: "Office_Table_Coffee_01_Black", label: "Coffee Table Black" },
  { category: "Tables", subcategory: "", name: "Office_Table_Coffee_02_White", label: "Coffee Table White" },
  { category: "Tables", subcategory: "", name: "Office_Table_Coffee_03_Brown", label: "Coffee Table Brown" },
  { category: "Tables", subcategory: "", name: "Office_Table_White_1x1_01", label: "Table White 1x1 01" },
  { category: "Tables", subcategory: "", name: "Office_Table_White_1x1_02", label: "Table White 1x1 02" },
  { category: "Tables", subcategory: "", name: "Office_Table_White_2x1_01", label: "Table White 2x1 01" },
  { category: "Tables", subcategory: "", name: "Office_Table_White_2x1_02", label: "Table White 2x1 02" },
  { category: "Tables", subcategory: "", name: "Office_Table_White_2x2_01", label: "Table White 2x2 01" },
  { category: "Tables", subcategory: "", name: "Office_Table_White_2x2_02", label: "Table White 2x2 02" },
  { category: "Tables", subcategory: "", name: "Office_Table_White_3x1_01", label: "Table White 3x1 01" },
  { category: "Tables", subcategory: "", name: "Office_Table_White_3x1_02", label: "Table White 3x1 02" },
  // Table Fragments
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_Brown_01", label: "Table Piece Brown 01" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_Brown_02", label: "Table Piece Brown 02" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_Brown_03", label: "Table Piece Brown 03" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_Brown_04", label: "Table Piece Brown 04" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_Brown_05", label: "Table Piece Brown 05" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_Brown_06", label: "Table Piece Brown 06" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_White_01", label: "Table Piece White 01" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_White_02", label: "Table Piece White 02" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_White_03", label: "Table Piece White 03" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_White_04", label: "Table Piece White 04" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_White_05", label: "Table Piece White 05" },
  { category: "Tables", subcategory: "Fragments", name: "Office_Table_Piece_White_06", label: "Table Piece White 06" },
  // Electronics
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_01", label: "PC 01" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_PC_02", label: "PC 02" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_01", label: "TV Wall 01" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_02", label: "TV Wall 02" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Wall_03", label: "TV Wall 03" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Stand_01", label: "TV Stand 01" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Stand_02", label: "TV Stand 02" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_TV_Stand_03", label: "TV Stand 03" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Phone", label: "Phone" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Tablet", label: "Tablet" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Printer", label: "Printer" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Fax", label: "Fax" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_GameQoob", label: "Console GameQoob" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_GameQoob_Remote", label: "GameQoob Remote" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Swotch_01", label: "Console Swotch 01" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Swotch_02", label: "Console Swotch 02" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Swotch_03", label: "Console Swotch 03" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Swotch_04", label: "Console Swotch 04" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Swotch_Remote_01", label: "Swotch Remote 01" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Swotch_Remote_02", label: "Swotch Remote 02" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Woo_01", label: "Console Woo 01" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Woo_02", label: "Console Woo 02" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Woo_03", label: "Console Woo 03" },
  { category: "Misc", subcategory: "Electronics", name: "Office_Misc_Console_Woo_Remote", label: "Woo Remote" },
  // Coffee
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Machine_01", label: "Coffee Machine 01" },
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Machine_02", label: "Coffee Machine 02" },
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Machine_03", label: "Coffee Machine 03" },
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Machine_04", label: "Coffee Machine 04" },
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Mug", label: "Coffee Mug" },
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Pot_01", label: "Coffee Pot 01" },
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Pot_02", label: "Coffee Pot 02" },
  { category: "Misc", subcategory: "Coffee", name: "Office_Misc_Coffee_Stream", label: "Coffee Stream" },
  // Trashcans
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Traschcan_Recycle_Blue", label: "Recycle Blue" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Traschcan_Recycle_Green", label: "Recycle Green" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Traschcan_Recycle_Red", label: "Recycle Red" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Traschcan_Recycle_Yellow", label: "Recycle Yellow" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Big_01", label: "Trashcan Big 01" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Big_02", label: "Trashcan Big 02" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Big_03", label: "Trashcan Big 03" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Big_04", label: "Trashcan Big 04" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Big_05", label: "Trashcan Big 05" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Small_01", label: "Trashcan Small 01" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Small_02", label: "Trashcan Small 02" },
  { category: "Misc", subcategory: "Trashcans", name: "Office_Misc_Trashcan_Small_03", label: "Trashcan Small 03" },
  // Misc items
  { category: "Misc", subcategory: "", name: "Office_Misc_Cabinet_01", label: "Cabinet 01" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Cabinet_02", label: "Cabinet 02" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Door_01", label: "Door 01" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Door_02", label: "Door 02" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Notebook", label: "Notebook" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Notepad", label: "Notepad" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Organizer", label: "Organizer" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Papers", label: "Papers" },
  { category: "Misc", subcategory: "", name: "Office_Misc_PictureFrame_01", label: "Picture Frame 01" },
  { category: "Misc", subcategory: "", name: "Office_Misc_PictureFrame_02", label: "Picture Frame 02" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Plant_01", label: "Plant 01" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Plant_02", label: "Plant 02" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Plant_03", label: "Plant 03" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Wall_Clock_01", label: "Wall Clock 01" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Wall_Clock_02", label: "Wall Clock 02" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Wall_Corkboard_01", label: "Corkboard 01" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Wall_Corkboard_02", label: "Corkboard 02" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Wall_Graph", label: "Wall Graph" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Whiteboard_01", label: "Whiteboard 01" },
  { category: "Misc", subcategory: "", name: "Office_Misc_Whiteboard_02", label: "Whiteboard 02" },
  // Door Fragments
  { category: "Misc", subcategory: "Fragments", name: "Office_Misc_Piece_Door_Frame_01", label: "Door Frame 01" },
  { category: "Misc", subcategory: "Fragments", name: "Office_Misc_Piece_Door_Panel_01", label: "Door Panel 01" },
  { category: "Misc", subcategory: "Fragments", name: "Office_Misc_Piece_Door_Panel_02", label: "Door Panel 02" },
  // Cubicles
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Dark_01", label: "Cubicle Dark 01" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Dark_02", label: "Cubicle Dark 02" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Dark_03", label: "Cubicle Dark 03" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Light_01", label: "Cubicle Light 01" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Light_02", label: "Cubicle Light 02" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Light_03", label: "Cubicle Light 03" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Regular_01", label: "Cubicle Regular 01" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Regular_02", label: "Cubicle Regular 02" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_Regular_03", label: "Cubicle Regular 03" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_White_01", label: "Cubicle White 01" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_White_02", label: "Cubicle White 02" },
  { category: "Cubicles", subcategory: "", name: "Office_Cubicle_White_03", label: "Cubicle White 03" },
];

const CATEGORIES = ["All", "Chairs", "Tables", "Electronics", "Coffee", "Trashcans", "Misc", "Cubicles"];

function AssetModel({ asset, position }: { asset: AssetDef; position: [number, number, number] }) {
  const basePath = asset.subcategory
    ? `${OFFICE_BASE}/${asset.category}/${asset.subcategory}`
    : `${OFFICE_BASE}/${asset.category}`;

  const texture = useLoader(THREE.TextureLoader, `${basePath}/${asset.name}.png`);
  const obj = useLoader(OBJLoader, `${basePath}/${asset.name}.obj`);

  const cloned = useMemo(() => {
    const clone = obj.clone(true);
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.material = new THREE.MeshStandardMaterial({
          map: texture,
          roughness: 0.8,
          metalness: 0.1,
        });
      }
    });
    return clone;
  }, [obj, texture]);

  return (
    <group position={position}>
      <primitive object={cloned} scale={1.8} />
      <Html position={[0, -0.5, 0]} center>
        <div className="text-white text-xs font-mono bg-black/80 px-2 py-1 rounded whitespace-nowrap border border-gray-700">
          {asset.label}
        </div>
      </Html>
    </group>
  );
}

export default function AssetsPage() {
  const [filter, setFilter] = useState("All");
  const [page, setPage] = useState(0);
  const perPage = 12;

  const filtered = useMemo(() => {
    if (filter === "All") return ALL_ASSETS;
    if (filter === "Electronics") return ALL_ASSETS.filter((a) => a.subcategory === "Electronics");
    if (filter === "Coffee") return ALL_ASSETS.filter((a) => a.subcategory === "Coffee");
    if (filter === "Trashcans") return ALL_ASSETS.filter((a) => a.subcategory === "Trashcans");
    if (filter === "Misc") return ALL_ASSETS.filter((a) => a.category === "Misc" && !a.subcategory);
    return ALL_ASSETS.filter((a) => a.category === filter);
  }, [filter]);

  const totalPages = Math.ceil(filtered.length / perPage);
  const pageItems = filtered.slice(page * perPage, (page + 1) * perPage);

  const cols = 4;
  const spacing = 5;

  const positions: [number, number, number][] = pageItems.map((_, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return [(col - (cols - 1) / 2) * spacing, 0, row * spacing];
  });

  return (
    <div className="h-screen bg-[#0A0E1A] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="p-3 text-center border-b border-gray-800 shrink-0">
        <h1 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#14F195] to-[#00D4FF]">
          OFFICE ASSET GALLERY
        </h1>
        <p className="text-gray-400 mt-1 font-mono text-sm">
          {filtered.length} items {filter !== "All" && `in "${filter}"`} — Page {page + 1}/{totalPages}
        </p>

        {/* Category filters */}
        <div className="flex gap-2 justify-center mt-3 flex-wrap">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => { setFilter(cat); setPage(0); }}
              className={`px-3 py-1 rounded text-xs font-bold transition-all ${
                filter === cat
                  ? "bg-[#14F195] text-black"
                  : "bg-gray-800 text-gray-300 hover:bg-gray-700 border border-gray-700"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex gap-2 justify-center mt-3">
            <button
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1 rounded text-xs font-bold bg-gray-800 text-white disabled:opacity-30 hover:bg-gray-700"
            >
              Prev
            </button>
            {Array.from({ length: totalPages }, (_, i) => (
              <button
                key={i}
                onClick={() => setPage(i)}
                className={`px-2 py-1 rounded text-xs font-bold ${
                  page === i ? "bg-[#00D4FF] text-black" : "bg-gray-800 text-gray-300 hover:bg-gray-700"
                }`}
              >
                {i + 1}
              </button>
            ))}
            <button
              disabled={page >= totalPages - 1}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded text-xs font-bold bg-gray-800 text-white disabled:opacity-30 hover:bg-gray-700"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {/* 3D Viewer */}
      <div className="flex-1 min-h-0">
        <Canvas shadows={{ type: THREE.PCFShadowMap }} camera={{ position: [0, 6, 14], fov: 50 }}>
          <ambientLight intensity={0.8} />
          <directionalLight 
            position={[5, 10, 5]} 
            castShadow 
            intensity={1.5}
            shadow-camera-left={-20}
            shadow-camera-right={20}
            shadow-camera-top={20}
            shadow-camera-bottom={-20}
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
          />
          <directionalLight position={[-5, 8, -5]} intensity={0.4} />

          <Plane args={[40, 30]} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 4]} receiveShadow>
            <meshStandardMaterial color="#1a2636" />
          </Plane>

          {pageItems.map((asset, i) => (
            <Suspense key={`${asset.name}-${page}`} fallback={null}>
              <AssetModel asset={asset} position={positions[i]} />
            </Suspense>
          ))}

          <OrbitControls
            enablePan
            minDistance={3}
            maxDistance={25}
            minPolarAngle={0.2}
            maxPolarAngle={Math.PI / 2.2}
            target={[0, 0, 3]}
          />
        </Canvas>
      </div>
    </div>
  );
}
