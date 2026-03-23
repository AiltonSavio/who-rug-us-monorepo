"use client";

import { useRef, useMemo, useEffect } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import { useGLTF, Html } from "@react-three/drei";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import * as THREE from "three";

const CHARACTER_BASE = "/assets/models/characters";
const CHARACTER_TEXTURE = "/assets/models/characters/Textures/colormap.png";

const CHARACTER_MODELS = [
  "character-male-a",
  "character-male-d",
  "character-male-e",
  "character-female-b",
  "character-female-c",
] as const;

export type CharacterModelId = (typeof CHARACTER_MODELS)[number];

export function getCharacterForPlayer(playerIndex: number): CharacterModelId {
  return CHARACTER_MODELS[playerIndex % CHARACTER_MODELS.length];
}

type Props = {
  player: {
    id: string;
    name: string;
    color: string;
    isAlive: boolean;
    facing?: number;
    x: number;
    z: number;
  };
  isLocal: boolean;
  characterModel: CharacterModelId;
  visible: boolean;
  rugging?: boolean;
  showName?: boolean;
  localPredictedRef?: React.MutableRefObject<{ x: number; z: number }>;
  localFacingRef?: React.MutableRefObject<number | null>;
};

function useCharacter(modelId: string) {
  const gltf = useGLTF(`${CHARACTER_BASE}/${modelId}.glb`);
  const texture = useLoader(THREE.TextureLoader, CHARACTER_TEXTURE);

  const { scene, mixer, animations } = useMemo(() => {
    // SkeletonUtils.clone properly handles GLTF scenes with animations
    const clone = cloneSkeleton(gltf.scene);

    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    const fixedMaterial = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.7,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });

    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.material = fixedMaterial;
      }
    });

    const m = new THREE.AnimationMixer(clone);
    const anims: Record<string, THREE.AnimationAction> = {};
    gltf.animations.forEach((clip) => {
      anims[clip.name] = m.clipAction(clip);
    });

    return { scene: clone, mixer: m, animations: anims };
  }, [gltf, texture]);

  return { scene, mixer, animations };
}

export function CharacterModel({ player, isLocal, characterModel, visible, rugging = false, showName = true, localPredictedRef, localFacingRef }: Props) {
  const ref = useRef<THREE.Group>(null);
  const prevTarget = useRef({ x: player.x, z: player.z });
  const smoothedVelocity = useRef(0);
  const lastFaceAngle = useRef<number | null>(null);
  const currentAnim = useRef<string>("");

  const { scene, mixer, animations } = useCharacter(characterModel);
  const initialized = useRef(false);
  const wasVisible = useRef(visible);

  // Reset snap flag when becoming visible so position snaps immediately
  if (visible && !wasVisible.current) {
    initialized.current = false;
  }
  wasVisible.current = visible;

  useEffect(() => {
    if (animations.idle) {
      animations.idle.play();
      currentAnim.current = "idle";
    }
  }, [animations]);

  useFrame((state, delta) => {
    if (!ref.current) return;

    mixer.update(delta);

    const targetX = (isLocal && localPredictedRef) ? localPredictedRef.current.x : player.x;
    const targetZ = (isLocal && localPredictedRef) ? localPredictedRef.current.z : player.z;

    // Snap on first frame or when teleported (large distance = seat assignment / meeting)
    const dx2 = targetX - ref.current.position.x;
    const dz2 = targetZ - ref.current.position.z;
    const distSq = dx2 * dx2 + dz2 * dz2;

    if (!initialized.current || distSq > 9) {
      // Snap immediately (first frame or teleport > 3 units)
      ref.current.position.x = targetX;
      ref.current.position.z = targetZ;
      if (player.facing !== undefined) {
        ref.current.rotation.y = player.facing;
        lastFaceAngle.current = null; // Reset so it uses player.facing until next move
      }
      initialized.current = true;
    } else if (isLocal) {
      // Snap local player exactly to predicted path (which is already smoothed)
      ref.current.position.x = targetX;
      ref.current.position.z = targetZ;
    } else {
      const alpha = 1 - Math.pow(1 - 0.15, delta * 60);
      ref.current.position.x = THREE.MathUtils.lerp(ref.current.position.x, targetX, alpha);
      ref.current.position.z = THREE.MathUtils.lerp(ref.current.position.z, targetZ, alpha);
    }

    // Detect movement from position delta with velocity smoothing
    // This prevents animation flickering for remote players who get discrete updates
    const dx = targetX - prevTarget.current.x;
    const dz = targetZ - prevTarget.current.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const speed = dist / Math.max(delta, 0.001);

    // Smooth velocity: ramp up instantly, decay smoothly
    if (speed > smoothedVelocity.current) {
      smoothedVelocity.current = speed;
    } else {
      const velocityAlpha = 1 - Math.pow(1 - 0.15, delta * 60);
      smoothedVelocity.current = THREE.MathUtils.lerp(smoothedVelocity.current, speed, velocityAlpha);
    }
    const isMoving = smoothedVelocity.current > 0.3;

    // Update facing: local player uses keyboard input ref, remote uses position deltas
    if (isLocal && localFacingRef) {
      // Local player: facing comes directly from keyboard input (no position noise)
      if (localFacingRef.current !== null) {
        lastFaceAngle.current = localFacingRef.current;
      }
    } else if (isMoving && dist > 0.05) {
      // Remote player: derive facing from position deltas
      lastFaceAngle.current = Math.atan2(dx, dz);
    }
    prevTarget.current = { x: targetX, z: targetZ };

    if (player.isAlive) {
      ref.current.position.y = 0;
      ref.current.rotation.x = 0;
      ref.current.rotation.z = 0;

      const targetAnim = rugging ? "interact-right" : (isMoving ? "walk" : "idle");
      if (targetAnim !== currentAnim.current && animations[targetAnim]) {
        const prev = animations[currentAnim.current];
        const next = animations[targetAnim];
        if (prev) prev.fadeOut(0.15);
        next.reset().fadeIn(0.15).play();
        if (targetAnim === "interact-right") {
          next.setLoop(THREE.LoopOnce, 1);
          next.clampWhenFinished = true;
        }
        currentAnim.current = targetAnim;
      }

      // Smoothly rotate toward target facing angle
      if (lastFaceAngle.current !== null) {
        const targetAngle = lastFaceAngle.current;
        const diff = ((targetAngle - ref.current.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        const rotAlpha = 1 - Math.pow(1 - 0.15, delta * 60);
        ref.current.rotation.y += diff * rotAlpha;
      }
    } else {
      if (currentAnim.current !== "die" && animations.die) {
        const prev = animations[currentAnim.current];
        if (prev) prev.fadeOut(0.2);
        animations.die.reset().fadeIn(0.2).setLoop(THREE.LoopOnce, 1).play();
        animations.die.clampWhenFinished = true;
        currentAnim.current = "die";
      }
    }
  });

  if (!visible) return null;

  return (
    <group ref={ref}>
      <primitive object={scene} scale={2} />
      {player.isAlive && showName && (
        <Html position={[0, 1.6, 0]} center>
          <div className="text-white text-xs font-bold bg-black/50 px-2 py-1 rounded whitespace-nowrap">
            {player.name}
          </div>
        </Html>
      )}
      {player.isAlive && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
          <ringGeometry args={[0.5, 0.65, 32]} />
          <meshBasicMaterial color={player.color} transparent opacity={0.7} />
        </mesh>
      )}
    </group>
  );
}

export function preloadCharacters() {
  CHARACTER_MODELS.forEach((id) => {
    useGLTF.preload(`${CHARACTER_BASE}/${id}.glb`);
  });
}
