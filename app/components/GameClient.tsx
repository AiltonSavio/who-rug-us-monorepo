"use client";

import { useEffect, useState, useRef, useMemo, useCallback, Suspense } from "react";
import { useGameWallet } from "@/contexts/GameWalletContext";
import { motion } from "motion/react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { useKeyboardControls, KeyboardControls } from "@react-three/drei";
import * as THREE from "three";
import { CharacterModel, getCharacterForPlayer, preloadCharacters } from "./game/CharacterModel";
import { CharacterIcon } from "./game/CharacterIcon";
import { OfficeMap, getPlayerRoom } from "./game/OfficeMap";
import { useGameState, type MergedGameState as GameState, type Player } from "@/hooks/useGameState";
import { type Task } from "@/hooks/useGameMatch";
import { useGameActions, setTxContext, getLastPing, getSpeedScale } from "@/hooks/useGameActions";
import { useTeeAuth } from "@/hooks/useTeeAuth";
import { TxThroughput } from "./game/TxThroughput";
import { PublicKey, Connection } from "@solana/web3.js";
import { SOLANA_CONFIG, COLORS } from "@/services/solana/config";
import { useChat } from "@/hooks/useChat";

// Preload character GLB models
preloadCharacters();

// Types imported from @/hooks/useGameMatch

function TaskMarkers({ tasks }: { tasks: Task[] }) {
  return (
    <>
      {tasks.map(t => {
        if (t.completed) return null;
        return (
          <group key={t.id} position={[t.x, 0, t.z]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
              <circleGeometry args={[0.8, 32]} />
              <meshBasicMaterial color={t.color} transparent opacity={0.4} />
            </mesh>
            <mesh position={[0, 0.5, 0]}>
              <cylinderGeometry args={[0.8, 0.8, 0.1, 32]} />
              <meshStandardMaterial color={t.color} emissive={t.color} emissiveIntensity={2} transparent opacity={0.6} />
            </mesh>
            <pointLight position={[0, 1, 0]} color={t.color} intensity={1} distance={3} />
          </group>
        );
      })}
    </>
  );
}

// Game actions are sent via Solana transactions (see useGameActions hook)

// --- 3D Components ---

import { useGLTF } from "@react-three/drei";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { CharacterModelId } from "./game/CharacterModel";

const CHARACTER_GLB_BASE = "/assets/models/characters";
const CHARACTER_GLB_TEXTURE = "/assets/models/characters/Textures/colormap.png";

function EjectedCharacter({ modelId }: { modelId: CharacterModelId }) {
  const gltf = useGLTF(`${CHARACTER_GLB_BASE}/${modelId}.glb`);
  const texture = useLoader(THREE.TextureLoader, CHARACTER_GLB_TEXTURE);
  const ref = useRef<THREE.Group>(null);
  const startTime = useRef<number | null>(null);

  const scene = useMemo(() => {
    const clone = cloneSkeleton(gltf.scene);
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: texture, roughness: 0.7, metalness: 0, side: THREE.DoubleSide,
    });
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) child.material = mat;
    });
    return clone;
  }, [gltf, texture]);

  useFrame((state) => {
    if (!ref.current) return;
    if (startTime.current === null) startTime.current = state.clock.elapsedTime;
    const t = (state.clock.elapsedTime - startTime.current) / 5; // 0→1 over 5 seconds
    const clamped = Math.min(t, 1);

    // Move from x=-3 to x=3 (75% of view), with tumble rotation
    ref.current.position.x = THREE.MathUtils.lerp(-3, 3, clamped);
    ref.current.position.y = Math.sin(clamped * Math.PI) * 0.5; // arc up then down
    ref.current.rotation.z = clamped * Math.PI * 4; // tumble
    ref.current.rotation.y = clamped * Math.PI * 2;
  });

  return (
    <group ref={ref}>
      <primitive object={scene} scale={2.5} />
    </group>
  );
}

const CHARACTER_RADIUS = 0.65;

// Room boundary definitions for collision
const ROOM_BOUNDS = [
  { x: 0, z: 0, hw: 11, hd: 11 },        // Meeting Room (octagon, large)
  { x: -31.9, z: 0, hw: 6.7, hd: 6.7 },  // Defi Room
  { x: 31.9, z: 0, hw: 6.7, hd: 6.7 },     // NFT Gallery
  { x: -31.9, z: 22.7, hw: 5, hd: 5 },   // Staking Vault
  { x: 0, z: 22.7, hw: 6.7, hd: 6.7 },    // Arcade
  { x: -16.8, z: 31, hw: 5, hd: 5 },        // Rollup Engine
  { x: 31.9, z: 22.7, hw: 5, hd: 5 },    // Memecoin Lab
];

// Hallway corridors — bounds overlap rooms to bridge the CHARACTER_RADIUS margin
const HALLWAYS = [
  { x: -18, z: 0, hw: 8 + CHARACTER_RADIUS, hd: 1.5 },      // Meeting ↔ Defi
  { x: 18, z: 0, hw: 8 + CHARACTER_RADIUS, hd: 1.5 },       // Meeting ↔ NFT
  { x: -31.9, z: 12, hw: 1.5, hd: 6 + CHARACTER_RADIUS },   // Defi ↔ Staking
  { x: 0, z: 13.5, hw: 1.5, hd: 3.8 + CHARACTER_RADIUS },   // Meeting ↔ Arcade
  { x: 31.9, z: 12, hw: 1.5, hd: 6 + CHARACTER_RADIUS },    // NFT ↔ Memecoin
  { x: -16.8, z: 22.7, hw: 10.7 + CHARACTER_RADIUS, hd: 1.5 }, // Arcade ↔ Staking
  { x: 16.8, z: 22.7, hw: 10.7 + CHARACTER_RADIUS, hd: 1.5 },  // Arcade ↔ Memecoin
  { x: -16.8, z: 25.5, hw: 1.5, hd: 2.0 + CHARACTER_RADIUS },  // Connector: Arcade↔Staking corridor down to Rollup Engine
];

function isInBounds(x: number, z: number): boolean {
  // Check rooms (shrink by character radius so the model stays inside walls)
  for (const r of ROOM_BOUNDS) {
    if (Math.abs(x - r.x) <= r.hw - CHARACTER_RADIUS && Math.abs(z - r.z) <= r.hd - CHARACTER_RADIUS) return true;
  }
  // Check hallways — apply margin on the narrow axis only (wide axis bridges to rooms)
  for (const h of HALLWAYS) {
    const isHorizontal = h.hw > h.hd;
    const mx = isHorizontal ? 0 : CHARACTER_RADIUS * 0.5;
    const mz = isHorizontal ? CHARACTER_RADIUS * 0.5 : 0;
    if (Math.abs(x - h.x) <= h.hw - mx && Math.abs(z - h.z) <= h.hd - mz) return true;
  }
  return false;
}

function LocalPlayerController({
  onMovePlayer,
  localPlayer,
  frozen,
  onPredictedMove,
  predictedPosRef,
  localFacingRef,
}: {
  onMovePlayer: (x: number, z: number) => void;
  localPlayer: Player | null;
  frozen: boolean;
  onPredictedMove: (x: number, z: number) => void;
  predictedPosRef: React.MutableRefObject<{ x: number; z: number }>;
  localFacingRef: React.MutableRefObject<number | null>;
}) {
  const [, getKeys] = useKeyboardControls();
  const BASE_SPEED = 5;
  const speedScaleRef = useRef(1.0);
  const initialized = useRef(false);
  const lastServerPos = useRef({ x: 0, z: 0 });
  const interpolatedTarget = useRef(new THREE.Vector3(0, 0, 0));
  const lastSendTime = useRef(0);
  const lastStateUpdateTime = useRef(0);
  const lastRoom = useRef<string | null>(null);
  const wasMoving = useRef(false);

  useFrame((state, delta) => {
    if (!localPlayer || !localPlayer.isAlive || frozen) return;

    // Dynamically scale speed based on network latency
    speedScaleRef.current = getSpeedScale();
    const speed = BASE_SPEED * speedScaleRef.current;

    // Detect server-side position jump (e.g. seat assignment, meeting teleport)
    const serverMoved = localPlayer.x !== lastServerPos.current.x || localPlayer.z !== lastServerPos.current.z;
    lastServerPos.current = { x: localPlayer.x, z: localPlayer.z };

    // Sync on first frame, or when server position jumps while player isn't moving
    const predDx = localPlayer.x - predictedPosRef.current.x;
    const predDz = localPlayer.z - predictedPosRef.current.z;
    const shouldSync = !initialized.current
      || (serverMoved && !wasMoving.current && (predDx * predDx + predDz * predDz) > 1)
      || (predDx * predDx + predDz * predDz) > 225;
    if (shouldSync) {
      predictedPosRef.current = { x: localPlayer.x, z: localPlayer.z };
      interpolatedTarget.current.set(localPlayer.x, 0, localPlayer.z);
      state.camera.position.set(localPlayer.x, 12, localPlayer.z + 8.5);
      initialized.current = true;
    }

    const { forward, backward, left, right } = getKeys();
    let dx = 0;
    let dz = 0;

    if (forward) dz -= 1;
    if (backward) dz += 1;
    if (left) dx -= 1;
    if (right) dx += 1;

    const isMovingInput = dx !== 0 || dz !== 0;

    // Track facing from keyboard input (not position deltas)
    if (isMovingInput) {
      localFacingRef.current = Math.atan2(dx, dz);
    }

    wasMoving.current = isMovingInput;

    if (isMovingInput) {
      const length = Math.sqrt(dx * dx + dz * dz);
      dx /= length;
      dz /= length;

      let newX = predictedPosRef.current.x + dx * speed * delta;
      let newZ = predictedPosRef.current.z + dz * speed * delta;

      // Collision: only move if destination is in bounds
      if (!isInBounds(newX, newZ)) {
        if (isInBounds(newX, predictedPosRef.current.z)) {
          newZ = predictedPosRef.current.z;
        } else if (isInBounds(predictedPosRef.current.x, newZ)) {
          newX = predictedPosRef.current.x;
        } else {
          newX = predictedPosRef.current.x;
          newZ = predictedPosRef.current.z;
        }
      }

      predictedPosRef.current = { x: newX, z: newZ };

      // Throttle network updates: scale with ping (fast connection → 10Hz, slow → 2Hz)
      const sendInterval = speedScaleRef.current >= 1.0 ? 0.1 : 0.1 / speedScaleRef.current;
      const now = state.clock.elapsedTime;
      if (now - lastSendTime.current > sendInterval) {
        onMovePlayer(newX, newZ);
        lastSendTime.current = now;
      }

      // Throttle React state updates for UI/Map (e.g., 10Hz or on room change)
      const currentRoom = getPlayerRoom(newX, newZ);
      const roomChanged = currentRoom !== lastRoom.current;
      if (roomChanged || now - lastStateUpdateTime.current > 0.1) {
        onPredictedMove(newX, newZ);
        lastStateUpdateTime.current = now;
        lastRoom.current = currentRoom;
      }
    } else {
      // Gently reconcile with server position ONLY when idle and difference is notable
      const diffX = localPlayer.x - predictedPosRef.current.x;
      const diffZ = localPlayer.z - predictedPosRef.current.z;
      const diffSq = diffX * diffX + diffZ * diffZ;

      if (diffSq > 0.25) { // Only reconcile if >0.5 units off
        const reconcileAlpha = 1 - Math.pow(1 - 0.05, delta * 60);
        predictedPosRef.current.x = THREE.MathUtils.lerp(predictedPosRef.current.x, localPlayer.x, reconcileAlpha);
        predictedPosRef.current.z = THREE.MathUtils.lerp(predictedPosRef.current.z, localPlayer.z, reconcileAlpha);
      }
      
      const now = state.clock.elapsedTime;
      if (now - lastStateUpdateTime.current > 0.1) {
        onPredictedMove(predictedPosRef.current.x, predictedPosRef.current.z);
        lastStateUpdateTime.current = now;
      }
    }

    // Camera follows predicted position directly
    const px = predictedPosRef.current.x;
    const pz = predictedPosRef.current.z;

    const camAlpha = 1 - Math.pow(1 - 0.1, delta * 60);
    state.camera.position.x = THREE.MathUtils.lerp(state.camera.position.x, px, camAlpha);
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, pz + 8.5, camAlpha);
    state.camera.position.y = 12;
    
    // Smoothly interpolate the look-at target
    interpolatedTarget.current.x = THREE.MathUtils.lerp(interpolatedTarget.current.x, px, camAlpha);
    interpolatedTarget.current.z = THREE.MathUtils.lerp(interpolatedTarget.current.z, pz, camAlpha);

    state.camera.lookAt(interpolatedTarget.current.x, 0, interpolatedTarget.current.z);
  });

  return null;
}

// --- Main Component ---
export default function GameClient({ user, sessionSigner }: { user: any; sessionSigner: import("@solana/web3.js").Keypair }) {
  const { publicKey, disconnect, signMessage } = useGameWallet();
  const { teeConnection, authenticate: authenticateTee } = useTeeAuth(publicKey, signMessage);
  const [matchId, setMatchIdState] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    const stored = sessionStorage.getItem("who-rug-us-match-id");
    return stored ? Number(stored) : null;
  });
  const setMatchId = useCallback((id: number | null) => {
    if (id !== null) sessionStorage.setItem("who-rug-us-match-id", String(id));
    else sessionStorage.removeItem("who-rug-us-match-id");
    setMatchIdState(id);
  }, []);
  const [joining, setJoining] = useState(false);
  const [queuePreview, setQueuePreview] = useState<{ playerCount: number; matchId: number } | null>(null);
  const { gameState, isErActive } = useGameState(matchId, publicKey, teeConnection);

  const actions = useGameActions(matchId, sessionSigner);


  // Poll current queue state for the matchmaking preview (before joining)
  useEffect(() => {
    if (matchId !== null) return; // Already joined, stop polling

    let cancelled = false;
    const poll = async () => {
      try {
        const queue = await actions.fetchQueue();
        if (cancelled || !queue) return;
        const currentId = Number(queue.currentMatchId);
        if (currentId > 0) {
          const match = await actions.fetchMatch(currentId);
          if (cancelled || !match) return;
          const phase = Object.keys(match.phase)[0];
          if (phase === "lobby") {
            setQueuePreview({ playerCount: match.playerCount, matchId: currentId });
          } else {
            setQueuePreview(null);
          }
        } else {
          setQueuePreview(null);
        }
      } catch {
        // ignore
      }
    };

    poll();
    const interval = setInterval(poll, 2000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [matchId, actions]);

  // Derive local player info from on-chain state
  const localPlayerId = publicKey?.toBase58() || "";
  const localPlayer = gameState?.players[localPlayerId] || null;
  const localRole = localPlayer?.role || "unassigned";

  const localPlayerColor = localPlayer?.color || "#FFFFFF";

  // Set tx feed context so outgoing txs show this player's color/name
  useEffect(() => {
    if (localPlayer) setTxContext(localPlayer.color, localPlayer.name);
  }, [localPlayer?.color, localPlayer?.name]);

  // Track ping for the throughput overlay
  const [erPing, setErPing] = useState<number | null>(null);
  useEffect(() => {
    const interval = setInterval(() => {
      const p = getLastPing();
      if (p !== null) setErPing(p);
    }, 500);
    return () => clearInterval(interval);
  }, []);
  const allPlayerWallets = useMemo(
    () => (gameState ? Object.keys(gameState.players) : []),
    [gameState?.phase, Object.keys(gameState?.players || {}).length]
  );
  const { messages: chatMessages, sendMessage: sendChatMessage } = useChat(
    matchId,
    user.displayName,
    localPlayerColor,
    localPlayerId,
    allPlayerWallets
  );
  const [chatInput, setChatInput] = useState("");

  const [movementFrozen, setMovementFrozen] = useState(false);
  const [rugCooldown, setRugCooldown] = useState(0);
  const [isRugging, setIsRugging] = useState(false);
  // Chat removed for on-chain version (will be added back with P2P relay)
  const [voteResults, setVoteResults] = useState<Record<string, string>>({});
  const [ejectionReveal, setEjectionReveal] = useState<{ name: string; color: string; wasScammer: boolean; playerIndex: number } | null>(null);
  const [localVote, setLocalVote] = useState<string | null>(null);
  const [roleRevealed, setRoleRevealed] = useState(false);
  const [votingTimer, setVotingTimer] = useState(60);

  // Countdown timer during voting phase
  // TODO: Replace with MagicBlock Cranks to auto-call end_voting on-chain
  useEffect(() => {
    if (gameState?.phase !== "voting") {
      setVotingTimer(60);
      return;
    }

    setVotingTimer(60);
    const interval = setInterval(() => {
      setVotingTimer((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          // Every player tries to end voting — the on-chain instruction
          // is permissionless so whoever's tx lands first resolves it
          actions.endVoting();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [gameState?.phase]);

  // Set roleRevealed after 5s of first entering "playing" — timer-based, survives unmounts
  useEffect(() => {
    if (gameState?.phase === "playing" && !roleRevealed) {
      const t = setTimeout(() => setRoleRevealed(true), 5000);
      return () => clearTimeout(t);
    }
  }, [gameState?.phase, roleRevealed]);
  const [ejectedPlayers, setEjectedPlayers] = useState<Set<string>>(new Set());
  const [predictedPos, setPredictedPos] = useState<{ x: number; z: number } | null>(null);
  const predictedPosRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const localFacingRef = useRef<number | null>(null);
  const hasMovedRef = useRef(false);

  // Init predicted position from server when player data first arrives
  const posInitialized = useRef(false);
  useEffect(() => {
    if (localPlayer && !posInitialized.current && (localPlayer.x !== 0 || localPlayer.z !== 0)) {
      predictedPosRef.current = { x: localPlayer.x, z: localPlayer.z };
      setPredictedPos({ x: localPlayer.x, z: localPlayer.z });
      posInitialized.current = true;
    }
  }, [localPlayer?.x, localPlayer?.z]);
  // Deaths only revealed during meetings, not in real-time
  const [knownDead, setKnownDead] = useState<Set<string>>(new Set());
  const [ruggedScreen, setRuggedScreen] = useState(false);
  const [activeTaskModal, setActiveTaskModal] = useState<Task | null>(null);
  const [taskProgress, setTaskProgress] = useState(0);
  const [isDoingTask, setIsDoingTask] = useState(false);
  const wasAlive = useRef(true);
  const prevPhase = useRef<string>("");

  // Reset ALL game state when matchId changes (new match or play again)
  useEffect(() => {
    posInitialized.current = false;
    hasMovedRef.current = false;
    wasAlive.current = true;
    prevPhase.current = "";
    predictedPosRef.current = { x: 0, z: 0 };
    setEjectedPlayers(new Set());
    setPredictedPos(null);
    setKnownDead(new Set());
    setRuggedScreen(false);
    setActiveTaskModal(null);
    setTaskProgress(0);
    setIsDoingTask(false);
    setMovementFrozen(false);
    setVoteResults({});
    setEjectionReveal(null);
    setLocalVote(null);
    setRoleRevealed(false);
  }, [matchId]);

  // Merge predicted position with local player for immediate visual feedback
  const localPlayerWithPrediction = localPlayer && predictedPos
    ? { ...localPlayer, x: predictedPos.x, z: predictedPos.z }
    : localPlayer;

  // Detect when local player gets rugged (killed by scammer during playing phase)
  useEffect(() => {
    if (!localPlayer) return;
    if (wasAlive.current && !localPlayer.isAlive && gameState?.phase === "playing") {
      // Check if this was a rug (killed during gameplay) vs a vote ejection
      // If we're the ejected player, the ejection reveal will handle it
      const wasEjected = gameState.ejectedPlayerId === localPlayerId;
      if (!wasEjected) {
        // Got rugged — show death screen (stay as spectator until game ends)
        setTimeout(() => {
          if (gamePhaseRef.current === "ended") return;
          setRuggedScreen(true);
          // Clear rugged screen after 4s, player stays as spectator
          setTimeout(() => setRuggedScreen(false), 4000);
        }, 1000);
      }
    }
    wasAlive.current = localPlayer.isAlive;
    // Clear matchId when dead so reload goes to main screen
    if (!localPlayer.isAlive) {
      sessionStorage.removeItem("who-rug-us-match-id");
    }
  }, [localPlayer?.isAlive]);

  // Detect when local player gets laid off (ejected via voting)
  const gamePhaseRef = useRef(gameState?.phase);
  gamePhaseRef.current = gameState?.phase;

  useEffect(() => {
    if (!gameState || !localPlayer) return;
    // Ejected player stays as spectator until game ends (no reload)
    if (gameState.ejectedPlayerId === localPlayerId && !localPlayer.isAlive) {
      // Just stay and watch — game end screen will show when match concludes
    }
  }, [gameState?.ejectedPlayerId, localPlayer?.isAlive]);

  // Reveal deaths only when entering meeting/voting phase or game end
  useEffect(() => {
    if (!gameState) return;
    const phase = gameState.phase;
    if (
      (phase === "meeting" || phase === "voting" || phase === "ended") &&
      prevPhase.current !== phase
    ) {
      setKnownDead((prev) => {
        const next = new Set(prev);
        Object.values(gameState.players).forEach((p) => {
          if (!p.isAlive) next.add(p.id);
        });
        return next;
      });
    }
    if ((phase === "meeting" || phase === "voting") && prevPhase.current === "playing") {
      setLocalVote(null);
      setVoteResults({});
    }
    prevPhase.current = phase;
  }, [gameState?.phase]);

  // Join match when user clicks "JOIN MATCH"
  const handleJoinMatch = useCallback(async () => {
    if (!publicKey || !sessionSigner || joining) return;
    setJoining(true);
    console.log("Joining queue...");

    try {
      const joinedMatchId = await actions.joinQueue();
      console.log("Joined match:", joinedMatchId);
      if (joinedMatchId !== null) {
        setMatchId(joinedMatchId);
      } else {
        console.error("joinQueue returned null");
      }
    } catch (e) {
      console.error("Join error:", e);
    } finally {
      setJoining(false);
    }
  }, [publicKey, sessionSigner, joining, actions]);

  // Auto-start when 5 players have joined (last player triggers)
  const delegatedRef = useRef(false);
  // Reset when matchId changes (new match or play again)
  useEffect(() => { delegatedRef.current = false; }, [matchId]);
  useEffect(() => {
    if (!gameState || !publicKey || !sessionSigner || delegatedRef.current) return;
    if (matchId === null) return;

    // If game is already past lobby (playing/voting/ended), we're resuming — skip setup
    if (gameState.phase !== "lobby") {
      delegatedRef.current = true;
      return;
    }

    const playerCount = Object.keys(gameState.players).length;
    const playerKeys = Object.keys(gameState.players);
    const isLastPlayer = playerKeys[playerKeys.length - 1] === localPlayerId;

    if (playerCount === 5 && isLastPlayer) {
      delegatedRef.current = true;

      // Check if match is already delegated (setup already done)
      const startGame = async () => {
        try {
          const { findGameMatchPda } = await import("@/services/solana/pda");
          const conn = new Connection(SOLANA_CONFIG.rpcUrl);
          const [matchPda] = findGameMatchPda(matchId);
          const info = await conn.getAccountInfo(matchPda);
          const isDelegated = info?.owner.toBase58() === "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh";

          if (isDelegated) {
            console.log("Match already delegated, skipping setup.");
            return;
          }

          if (SOLANA_CONFIG.isLocal) {
            console.log("Requesting VRF on base layer (localnet)...");
            await actions.requestStartVrfBaseLayer(matchId);
            console.log("Waiting for VRF fulfillment + phase change...");
            await actions.waitForGameReady(matchId, 30_000);
            console.log("Game ready! Delegating to ER...");
            await actions.delegateMatch(matchId);
            await new Promise((r) => setTimeout(r, 3000));
            console.log("Match delegated to ER!");
          } else {
            // DEVNET: init secrets, VRF on base layer, then delegate all
            console.log("Setting up player secrets...");
            await actions.initPrivateAccounts(matchId);
            console.log("Requesting VRF on base layer...");
            await actions.requestStartVrfBaseLayer(matchId);
            console.log("Waiting for VRF fulfillment...");
            await actions.waitForGameReady(matchId, 60_000);
            // Authenticate with TEE before delegation so we can read secrets immediately
            console.log("Authenticating with TEE...");
            await authenticateTee();
            console.log("Delegating match + secrets to ER/TEE...");
            await actions.delegateAndStartGame(matchId);
          }
        } catch (e) {
          console.error("Start game error:", e);
          delegatedRef.current = false;
        }
      };
      startGame();
    }
  }, [gameState, publicKey, sessionSigner, matchId]);

  // Detect role assignment (transition to playing phase)
  const prevRoleRef = useRef<string>("unassigned");
  useEffect(() => {
    if (localRole !== "unassigned" && prevRoleRef.current === "unassigned") {
      setMovementFrozen(true);
      setTimeout(() => setMovementFrozen(false), 5000);
      // Authenticate with TEE when game starts (for reading private PlayerSecret)
      authenticateTee();
    }
    prevRoleRef.current = localRole;
  }, [localRole, authenticateTee]);

  // Detect ejection results from state changes
  // Detect voting results when phase transitions from voting → playing/ended
  const prevPhaseForEjection = useRef<string>("");
  useEffect(() => {
    if (!gameState) return;
    const phase = gameState.phase;
    const wasVoting = prevPhaseForEjection.current === "voting";
    prevPhaseForEjection.current = phase;

    if (!wasVoting) return;

    // Phase just changed from voting to something else — show results
    const ejectedId = gameState.ejectedPlayerId;
    if (ejectedId) {
      const ep = Object.values(gameState.players).find(p => p.id === ejectedId);
      if (ep) {
        const playerIndex = Object.keys(gameState.players).indexOf(ejectedId);
        setEjectionReveal({
          name: ep.name,
          color: ep.color,
          wasScammer: ep.role === "scammer",
          playerIndex,
        });
        setKnownDead((prev) => new Set(prev).add(ejectedId));
        setTimeout(() => setEjectionReveal(null), 5000);
      }
    } else {
      setEjectionReveal({ name: "No one", color: "#888", wasScammer: false, playerIndex: 0 });
      setTimeout(() => setEjectionReveal(null), 5000);
    }

    // After meeting ends, remove all known dead bodies from the map
    setEjectedPlayers((prev) => {
      const next = new Set(prev);
      Object.values(gameState.players).forEach((p) => {
        if (!p.isAlive) next.add(p.id);
      });
      return next;
    });
  }, [gameState?.phase]);

  // --- Pending close: this tab paid for a match that needs closing ---
  const pendingCloseMatch = typeof window !== "undefined" ? sessionStorage.getItem("who-rug-us-paid-match") : null;
  if (!gameState && pendingCloseMatch) {
    const pendingMatchId = Number(pendingCloseMatch);
    return (
      <div className="min-h-screen bg-[#0A0E1A] text-white flex flex-col items-center justify-center p-8">
        <h1 className="text-6xl font-black mb-12 text-transparent bg-clip-text bg-gradient-to-r from-[#14F195] to-[#00D4FF] glitch-text" data-text="WHO RUG US?">
          WHO RUG US?
        </h1>
        <div className="bg-[#112233] p-8 rounded-xl border border-[#FF9900] shadow-[0_0_20px_rgba(255,153,0,0.3)] w-full max-w-md text-center">
          <h2 className="text-2xl font-bold mb-4 text-[#FF9900]">CLOSE PREVIOUS MATCH</h2>
          <p className="text-gray-400 font-mono text-sm mb-6">
            You paid for match #{pendingMatchId}. Close the accounts to get your rent back.
          </p>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={async () => {
              try { await actions.closeMatch(pendingMatchId); } catch (e) { console.error("Close failed:", e); }
              setMatchId(null); // go to matchmaking
            }}
            className="w-full py-4 bg-[#FF9900] text-black font-bold rounded-lg text-lg uppercase tracking-wider mb-4"
          >
            CLOSE & RETURN RENT
          </motion.button>
          <button
            onClick={() => {
              sessionStorage.removeItem("who-rug-us-paid-match");
              setMatchId(null);
            }}
            className="text-gray-500 text-sm hover:text-white transition-colors"
          >
            Skip (forfeit rent)
          </button>
        </div>
      </div>
    );
  }

  // --- Pre-join: show lobby with JOIN MATCH button ---
  if (!gameState) {
    const previewCount = queuePreview?.playerCount ?? 0;
    return (
      <div className="min-h-screen bg-[#0A0E1A] text-white flex flex-col items-center justify-center p-8">
        <h1 className="text-6xl font-black mb-12 text-transparent bg-clip-text bg-gradient-to-r from-[#14F195] to-[#00D4FF] glitch-text" data-text="WHO RUG US?">
          WHO RUG US?
        </h1>

        <div className="bg-[#112233] p-8 rounded-xl border border-[#00D4FF] shadow-[0_0_20px_rgba(0,212,255,0.3)] w-full max-w-md text-center">
          <h2 className="text-2xl font-bold mb-4 text-[#FF2D78]">MATCHMAKING</h2>
          <p className="text-gray-400 font-mono text-sm mb-2">
            Playing as <span className="text-[#14F195]">{user.displayName}</span>
          </p>
          <p className="text-xl mb-6 font-mono">
            Players in queue: <span className="text-[#14F195]">{previewCount}/5</span>
          </p>

          <div className="flex justify-center gap-4 mb-8">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={`slot-${i}`}
                className={`w-14 h-14 rounded-full border-2 ${
                  i < previewCount
                    ? "border-[#14F195] bg-[#14F195]/20"
                    : "border-dashed border-gray-600"
                }`}
              />
            ))}
          </div>

          <motion.button
            whileHover={{ scale: 1.05, boxShadow: "0 0 20px rgba(20, 241, 149, 0.8)" }}
            whileTap={{ scale: 0.95 }}
            onClick={handleJoinMatch}
            disabled={joining}
            className="w-full py-4 bg-[#14F195] text-black font-bold rounded-lg text-xl uppercase tracking-wider border-2 border-transparent hover:border-white glitch-button glitch-button-green disabled:opacity-50"
            data-text={joining ? "JOINING..." : "JOIN MATCH"}
          >
            {joining ? "JOINING..." : "JOIN MATCH"}
          </motion.button>

          <p className="text-gray-500 font-mono text-xs mt-4">
            Fully on-chain via MagicBlock Ephemeral Rollups
          </p>
        </div>

        <button
          onClick={() => disconnect()}
          className="text-xs text-gray-500 underline hover:text-white transition-colors mt-6"
        >
          Disconnect wallet
        </button>

      </div>
    );
  }

  // --- Screen 1: Lobby (joined, waiting for players OR game starting) ---
  // Stay on lobby screen until ER is active with playing phase data
  if (gameState.phase === "lobby" || (gameState.phase === "playing" && !isErActive)) {
    const playerCount = Object.keys(gameState.players).length;
    return (
      <div className="min-h-screen bg-[#0A0E1A] text-white flex flex-col items-center justify-center p-8">
        <h1 className="text-6xl font-black mb-12 text-transparent bg-clip-text bg-gradient-to-r from-[#14F195] to-[#00D4FF] glitch-text" data-text="WHO RUG US?">
          WHO RUG US?
        </h1>

        <div className="bg-[#112233] p-8 rounded-xl border border-[#00D4FF] shadow-[0_0_20px_rgba(0,212,255,0.3)] w-full max-w-md text-center">
          <h2 className="text-2xl font-bold mb-4 text-[#FF2D78]">MATCHMAKING QUEUE</h2>
          <p className="text-xl mb-8 font-mono">Players in queue: <span className="text-[#14F195]">{playerCount}/5</span></p>

          <div className="flex justify-center gap-4 mb-8">
            {Object.values(gameState.players).map((p, index) => (
              <motion.div key={p.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
                <CharacterIcon modelId={getCharacterForPlayer(index)} color={p.color} size={56} name={p.name} />
              </motion.div>
            ))}
            {Array.from({ length: 5 - playerCount }).map((_, i) => (
              <div key={`empty-${i}`} className="w-14 h-14 rounded-full border-2 border-dashed border-gray-600" />
            ))}
          </div>

          {playerCount === 5 || gameState.phase === "playing" ? (
            <motion.div
              animate={{ opacity: [0.5, 1, 0.5] }}
              transition={{ repeat: Infinity, duration: 1 }}
              className="text-[#14F195] font-bold text-xl"
            >
              STARTING GAME...
            </motion.div>
          ) : (
            <div className="text-gray-400 font-mono text-sm">Waiting for more players...</div>
          )}
        </div>
      </div>
    );
  }

  // --- Screen 3: Meeting / Voting ---
  if (gameState.phase === "meeting" || gameState.phase === "voting" || ejectionReveal) {
    return (
      <div className="min-h-screen bg-[#0A0E1A] text-white flex flex-col p-4 md:p-8 relative">
        {/* Ejection reveal overlay */}
        {ejectionReveal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black/90"
          >
            {ejectionReveal.name === "No one" ? (
              <>
                <motion.h1
                  initial={{ y: 30, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.3 }}
                  className="text-5xl md:text-7xl font-black mb-6 text-gray-400 text-center"
                >
                  No one was laid off.
                </motion.h1>
              </>
            ) : (
              <>
                <div className="absolute inset-0 pointer-events-none" style={{ top: "15%", height: "40%" }}>
                  <Canvas camera={{ position: [0, 0.5, 3], fov: 40 }} gl={{ alpha: true }}>
                    <ambientLight intensity={1} />
                    <directionalLight position={[3, 5, 3]} intensity={1.2} />
                    <Suspense fallback={null}>
                      <EjectedCharacter modelId={getCharacterForPlayer(ejectionReveal.playerIndex)} />
                    </Suspense>
                  </Canvas>
                </div>

                <motion.h1
                  initial={{ y: 30, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.3 }}
                  className="text-5xl md:text-7xl font-black mb-6 text-center z-10"
                  style={{ color: ejectionReveal.color }}
                >
                  {ejectionReveal.name}
                </motion.h1>
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 1 }}
                  className="text-2xl font-mono mb-4 text-gray-300 z-10"
                >
                  has been laid off.
                </motion.p>
                <motion.p
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: 2 }}
                  className={`text-xl font-bold z-10 ${ejectionReveal.wasScammer ? "text-[#14F195]" : "text-[#FF2D78]"}`}
                >
                  {ejectionReveal.wasScammer ? "They were the Scammer." : "They were not the Scammer."}
                </motion.p>
              </>
            )}
          </motion.div>
        )}

        <div className="text-center mb-8">
          <h1 className="text-4xl md:text-6xl font-black text-[#FF2D78] glitch-text uppercase" data-text={gameState.meetingReason}>
            {gameState.meetingReason}
          </h1>
          {gameState.phase === "voting" && (
            <div className="text-2xl font-mono mt-4 text-[#00D4FF]">
              Time remaining: {votingTimer}s
            </div>
          )}
        </div>

        <div className="flex justify-center gap-4 mb-8 flex-wrap">
          {Object.values(gameState.players).map((p, index) => (
            <div key={p.id} className="flex flex-col items-center">
              <CharacterIcon
                modelId={getCharacterForPlayer(index)}
                color={p.color}
                size={64}
                dead={!p.isAlive}
                voted={p.id === localPlayerId ? (localVote !== null || p.hasVoted) : p.hasVoted}
                name={p.name}
              />
              <span className="mt-2 font-mono text-sm">{p.name}</span>
            </div>
          ))}
        </div>

        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-8 max-w-6xl mx-auto w-full">
          {/* Chat Panel */}
          <div className="bg-[#112233] border border-gray-700 rounded-xl flex flex-col overflow-hidden h-[400px]">
            <div className="bg-gray-800 p-3 font-bold border-b border-gray-700">DISCUSSION</div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {chatMessages.length === 0 && (
                <div className="text-gray-500 font-mono text-sm text-center mt-8">No messages yet...</div>
              )}
              {chatMessages.map((msg, i) => (
                <div key={i} className="flex items-start gap-2">
                  <div className="w-3 h-3 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: msg.color }} />
                  <div>
                    <span className="font-bold mr-2" style={{ color: msg.color }}>{msg.sender}:</span>
                    <span className="text-gray-200">{msg.message}</span>
                  </div>
                </div>
              ))}
            </div>
            {localPlayer?.isAlive ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (chatInput.trim()) {
                    sendChatMessage(chatInput.trim());
                    setChatInput("");
                  }
                }}
                className="p-3 border-t border-gray-700 flex gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Type a message..."
                  className="flex-1 bg-gray-900 border border-gray-600 rounded px-3 py-2 text-white focus:outline-none focus:border-[#00D4FF]"
                />
                <button type="submit" className="bg-[#00D4FF] text-black px-4 py-2 rounded font-bold hover:bg-opacity-80">SEND</button>
              </form>
            ) : (
              <div className="p-3 border-t border-gray-700 text-center text-gray-500 font-mono text-sm">
                You are eliminated — spectating
              </div>
            )}
          </div>

          {/* Voting Panel */}
          <div className="bg-[#112233] border border-gray-700 rounded-xl flex flex-col overflow-hidden h-[400px]">
            <div className="bg-gray-800 p-3 font-bold border-b border-gray-700">
              {localPlayer?.isAlive ? "CAST YOUR VOTE" : "VOTING IN PROGRESS"}
            </div>
            {!localPlayer?.isAlive ? (
              <div className="flex-1 flex items-center justify-center text-gray-500 font-mono">
                You are eliminated — spectating
              </div>
            ) : (
            <div className="flex-1 overflow-y-auto p-4 grid grid-cols-2 gap-4">
              {Object.values(gameState.players).map((p, index) => {
                if (!p.isAlive) return null;
                const isMe = p.id === localPlayerId;
                const hasVoted = localVote !== null || localPlayer?.hasVoted;
                const canVote = gameState.phase === "voting" && localPlayer?.isAlive && !hasVoted;
                const votedForThis = localVote === p.id || localPlayer?.votedFor === p.id;

                return (
                  <button
                    key={p.id}
                    disabled={!canVote || isMe}
                    onClick={() => {
                      const playerKeys = Object.keys(gameState.players);
                      const targetIdx = playerKeys.indexOf(p.id);
                      setLocalVote(p.id);
                      actions.castVote(targetIdx);
                    }}
                    className="p-4 rounded-lg flex items-center gap-3 border-2 transition-all"
                    style={{
                      opacity: isMe ? 0.5 : 1,
                      cursor: isMe ? "not-allowed" : canVote ? "pointer" : "default",
                      borderColor: votedForThis ? "#FF2D78" : "#374151",
                      backgroundColor: votedForThis ? "rgba(255,45,120,0.2)" : "#1f2937",
                    }}
                  >
                    <CharacterIcon modelId={getCharacterForPlayer(index)} color={p.color} size={32} />
                    <span className="font-bold">{p.name} {isMe && "(You)"}</span>
                    
                    {/* Show votes if voting ended */}
                    {Object.keys(voteResults).length > 0 && (
                      <div className="ml-auto flex gap-1">
                        {Object.entries(voteResults).filter(([_, targetId]) => targetId === p.id).map(([voterId, _]) => {
                          const voter = gameState.players[voterId];
                          return <div key={voterId} className="w-3 h-3 rounded-full" style={{ backgroundColor: voter?.color }} title={`Voted by ${voter?.name}`} />
                        })}
                      </div>
                    )}
                  </button>
                );
              })}
              
              <button
                disabled={!(gameState.phase === "voting" && localPlayer?.isAlive && !(localVote !== null || localPlayer?.hasVoted))}
                onClick={() => {
                  setLocalVote("skip");
                  actions.castVote(5); // 5 = skip
                }}
                className={`col-span-2 p-4 rounded-lg border-2 border-gray-600 text-center font-bold text-gray-400 hover:text-white hover:border-white transition-all
                  ${localVote === "skip" || localPlayer?.votedFor === "skip" ? 'border-white text-white bg-white/10' : ''}
                `}
              >
                SKIP VOTE
              </button>
            </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- Screen 4: Game Over ---
  if (gameState.phase === "ended") {
    const isFrensWin = gameState.winner === "frens";
    const isScammer = localRole === "scammer";

    let endTitle: string;
    let endSubtitle: string;
    let endColor: string;

    if (isFrensWin && !isScammer) {
      endTitle = "WAGMI!";
      endSubtitle = "The scammer has been identified. Funds are safu.";
      endColor = "#14F195";
    } else if (isFrensWin && isScammer) {
      endTitle = "DOXXED!";
      endSubtitle = "Your identity has been revealed. Nowhere to run.";
      endColor = "#FF2D78";
    } else if (!isFrensWin && isScammer) {
      endTitle = "BAGS SECURED!";
      endSubtitle = "You played them all.";
      endColor = "#14F195";
    } else {
      endTitle = "RUGGED!";
      endSubtitle = "The scammer took everything.";
      endColor = "#FF2D78";
    }

    return (
      <div className="min-h-screen bg-[#0A0E1A] text-white flex flex-col items-center justify-center p-8 relative overflow-hidden">
        <div className={`absolute inset-0 opacity-40 bg-contain bg-center bg-no-repeat mix-blend-overlay ${isFrensWin ? "bg-[url('/assets/bull-win.png')]" : "bg-[url('/assets/bear-rug.png')]"}`} />

        <motion.h1
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="text-6xl md:text-8xl font-black mb-4 glitch-text z-10 text-center"
          style={{ color: endColor, textShadow: `0 0 30px ${endColor}` }}
          data-text={endTitle}
        >
          {endTitle}
        </motion.h1>

        <p className="text-2xl font-mono mb-12 z-10 text-center">
          {endSubtitle}
        </p>

        <div className="flex flex-wrap justify-center gap-8 mb-12 z-10">
          {Object.values(gameState.players).map((p, index) => (
            <div key={p.id} className="flex flex-col items-center bg-black/50 p-6 rounded-xl border border-gray-700">
              <CharacterIcon
                modelId={getCharacterForPlayer(index)}
                color={p.role === "scammer" ? "#FF2D78" : "#14F195"}
                size={80}
                dead={!p.isAlive}
                name={p.name}
              />
              <span className="font-bold text-xl mt-2">{p.name}</span>
              <span className={`font-mono mt-2 px-3 py-1 rounded text-sm font-bold ${p.role === 'scammer' ? 'bg-[#FF2D78] text-white' : 'bg-[#14F195] text-black'}`}>
                {p.role.toUpperCase()}
              </span>
            </div>
          ))}
        </div>

        <motion.button
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{
            opacity: { delay: 0.5 },
            scale: { type: "spring", stiffness: 400, damping: 10 },
          }}
          whileHover={{
            scale: 1.05,
            boxShadow: "0 0 20px rgba(0, 212, 255, 0.8)",
          }}
          whileTap={{ scale: 0.95 }}
          onClick={async () => {
            const paidMatch = sessionStorage.getItem("who-rug-us-paid-match");
            const iPaid = paidMatch === String(matchId);

            if (iPaid && matchId !== null) {
              // This tab paid for setup — close accounts to return rent
              try { await actions.closeMatch(matchId); } catch (e) { console.error("Close failed:", e); }
            }
            setMatchId(null);
          }}
          className="px-8 py-4 bg-[#00D4FF] text-black font-bold rounded-lg text-xl uppercase tracking-wider z-10 border-2 border-transparent hover:border-white glitch-button glitch-button-blue"
          data-text="PLAY AGAIN"
        >
          {sessionStorage.getItem("who-rug-us-paid-match") === String(matchId) ? "CLOSE & PLAY AGAIN" : "PLAY AGAIN"}
        </motion.button>
      </div>
    );
  }

  // --- Screen 2: The Game (Playing) ---
  const totalTasks = gameState.totalTasks;
  const completedTasks = gameState.completedTasks;
  const progressPercent = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 0;

  // Determine available actions
  let canReport = false;
  let reportTarget = "";
  let canRug = false;
  let rugTarget = "";
  let canEmergency = false;
  let canTask = false;
  let taskToStart: Task | null = null;

  if (localPlayer?.isAlive) {
    // Check for bodies (skip ejected players — they vanish)
    Object.values(gameState.players).forEach(p => {
      if (!p.isAlive && !ejectedPlayers.has(p.id)) {
        const dist = Math.sqrt(Math.pow(localPlayer.x - p.x, 2) + Math.pow(localPlayer.z - p.z, 2));
        if (dist < 3) {
          canReport = true;
          reportTarget = p.id;
        }
      }
    });

    // Check for rug targets (if scammer)
    if (localRole === "scammer") {
      Object.values(gameState.players).forEach(p => {
        if (p.isAlive && p.id !== localPlayerId) {
          const dist = Math.sqrt(Math.pow(localPlayer.x - p.x, 2) + Math.pow(localPlayer.z - p.z, 2));
          if (dist < 3) {
            canRug = true;
            rugTarget = p.id;
          }
        }
      });
    }

    // Check for emergency meeting (in Meeting Room, one per match)
    if (localPlayer.x >= -11 && localPlayer.x <= 11 && localPlayer.z >= -11 && localPlayer.z <= 11 && !localPlayer.hasCalledEmergency) {
      canEmergency = true;
    }

    // Check for tasks (nearby task markers)
    localPlayer.tasks.forEach(t => {
      if (!t.completed) {
        const dist = Math.sqrt(Math.pow(localPlayer.x - t.x, 2) + Math.pow(localPlayer.z - t.z, 2));
        if (dist < 2) {
          canTask = true;
          taskToStart = t;
        }
      }
    });
  }

  return (
    <KeyboardControls
      map={[
        { name: "forward", keys: ["ArrowUp", "w", "W"] },
        { name: "backward", keys: ["ArrowDown", "s", "S"] },
        { name: "left", keys: ["ArrowLeft", "a", "A"] },
        { name: "right", keys: ["ArrowRight", "d", "D"] },
      ]}
    >
      <div className="flex h-screen w-full bg-black overflow-hidden relative">

        {/* Task Modal */}
        {activeTaskModal && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-4">
            <div className="bg-[#112233] border-2 border-[#00D4FF] rounded-xl w-full max-w-md overflow-hidden shadow-[0_0_30px_rgba(0,212,255,0.4)]">
              <div className="p-6 border-b border-gray-800 bg-[#0A0E1A] flex justify-between items-center">
                <h2 className="text-xl font-bold text-white uppercase tracking-wider">{activeTaskModal.name}</h2>
                <button onClick={() => { setActiveTaskModal(null); setIsDoingTask(false); setTaskProgress(0); setMovementFrozen(false); }} className="text-gray-400 hover:text-white">✕</button>
              </div>
              
              <div className="p-8 flex flex-col items-center gap-8">
                {!isDoingTask && taskProgress === 0 ? (
                  <>
                    <div className="w-24 h-24 rounded-full border-4 border-dashed border-[#00D4FF]/30 flex items-center justify-center">
                      <div className="w-16 h-16 rounded-full" style={{ backgroundColor: activeTaskModal.color, boxShadow: `0 0 20px ${activeTaskModal.color}` }} />
                    </div>
                    <p className="text-center text-gray-300 font-mono">Ready to begin this task?</p>
                    <button
                      onClick={() => {
                        // Send start_task tx on-chain
                        const taskIdx = localPlayer?.tasks.findIndex(t => t.id === activeTaskModal.id) ?? -1;
                        if (taskIdx >= 0) actions.startTask(taskIdx);

                        setIsDoingTask(true);
                        const start = Date.now();
                        const duration = 5000;
                        const interval = setInterval(() => {
                          const now = Date.now();
                          const p = Math.min(((now - start) / duration) * 100, 100);
                          setTaskProgress(p);
                          if (p >= 100) {
                            clearInterval(interval);
                            setIsDoingTask(false);
                          }
                        }, 50);
                      }}
                      className="w-full py-4 bg-[#14F195] text-black font-bold rounded-lg hover:bg-opacity-80 active:scale-95 transition-all uppercase tracking-widest"
                    >
                      START TASK
                    </button>
                  </>
                ) : (
                  <>
                    <div className="w-full space-y-4">
                      <div className="flex justify-between font-mono text-sm text-[#00D4FF]">
                        <span>{taskProgress < 100 ? "PROCESSING..." : "TASK COMPLETE"}</span>
                        <span>{Math.round(taskProgress)}%</span>
                      </div>
                      <div className="w-full h-6 bg-gray-900 rounded-full border border-gray-700 overflow-hidden">
                        <motion.div 
                          className="h-full bg-[#14F195]"
                          initial={{ width: 0 }}
                          animate={{ width: `${taskProgress}%` }}
                          style={{ boxShadow: `0 0 15px #14F195` }}
                        />
                      </div>
                    </div>
                    
                    {taskProgress >= 100 ? (
                      <button
                        onClick={() => {
                          // Find task index within player's tasks
                          const taskIdx = localPlayer?.tasks.findIndex(t => t.id === activeTaskModal.id) ?? -1;
                          if (taskIdx >= 0) actions.completeTask(taskIdx);
                          setActiveTaskModal(null);
                          setTaskProgress(0);
                          setIsDoingTask(false);
                          setMovementFrozen(false);
                        }}
                        className="w-full py-4 bg-[#00D4FF] text-black font-bold rounded-lg hover:bg-opacity-80 active:scale-95 transition-all uppercase tracking-widest animate-pulse"
                      >
                        FINISH TASK
                      </button>
                    ) : (
                      <div className="py-4 text-gray-500 font-bold uppercase tracking-widest">
                        DO NOT DISCONNECT...
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* RUGGED death screen */}
        {ruggedScreen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8 }}
            className="absolute inset-0 z-[100] flex flex-col items-center justify-center bg-black/90"
          >
            <motion.h1
              initial={{ scale: 3, opacity: 0 }}
              animate={{ scale: 1, opacity: [0, 1, 1, 0] }}
              transition={{
                scale: { duration: 0.6, ease: "easeOut" },
                opacity: { duration: 3.5, times: [0, 0.15, 0.7, 1] },
              }}
              className="text-8xl md:text-9xl font-black uppercase tracking-widest"
              style={{
                color: "#FF2D78",
                textShadow: "0 0 40px #FF2D78, 0 0 80px #FF2D7880, 0 0 120px #FF2D7840",
              }}
            >
              RUGGED
            </motion.h1>
          </motion.div>
        )}

        {/* Role Reveal Overlay — only shows once at game start */}
        {!roleRevealed && (
          <motion.div
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 2, delay: 3 }}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#0A0E1A] pointer-events-none"
          >
            <h2 className="text-4xl text-white mb-4">You are a</h2>
            <h1
              className="text-8xl font-black uppercase glitch-text"
              style={{ color: localRole === 'scammer' ? '#FF2D78' : '#14F195' }}
              data-text={localRole}
            >
              {localRole}
            </h1>
            <p className="text-xl mt-8 text-gray-400 font-mono">
              {localRole === 'scammer' ? 'Rug the frens before they complete all tasks.' : 'Complete tasks and find the scammer.'}
            </p>
          </motion.div>
        )}

        {/* 3D View (Left) */}
        <div className="flex-1 relative" style={{ zIndex: activeTaskModal ? 0 : 'auto' }}>
          {/* ER Throughput Overlay */}
          <TxThroughput ping={erPing} />
          <Canvas shadows={{ type: THREE.PCFShadowMap }} camera={{ position: [0, 10, 10], fov: 50 }}>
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
            <pointLight position={[0, 5, 0]} intensity={0.8} color="#14F195" />
            
            <Suspense fallback={null}>
              <OfficeMap localPlayer={localPlayerWithPrediction || null} />
            </Suspense>

            {localPlayer?.tasks && (
              <TaskMarkers tasks={localPlayer.tasks} />
            )}

            <LocalPlayerController
              onMovePlayer={(x, z) => actions.movePlayer(x, z)}
              localPlayer={localPlayer || null}
              frozen={movementFrozen}
              onPredictedMove={(x, z) => { hasMovedRef.current = true; setPredictedPos({ x, z }); }}
              predictedPosRef={predictedPosRef}
              localFacingRef={localFacingRef}
            />

            {(() => {
              const lp = localPlayerWithPrediction;
              const localRoom = lp ? getPlayerRoom(lp.x, lp.z) : null;
              return Object.values(gameState.players).map((p, index) => {
                // Use predicted position for local player's character
                const displayPlayer = p.id === localPlayerId && localPlayerWithPrediction
                  ? localPlayerWithPrediction
                  : p;
                const playerRoom = getPlayerRoom(displayPlayer.x, displayPlayer.z);
                // See other players if: same room, or both in corridors and nearby
                const bothInCorridor = localRoom === null && playerRoom === null;
                const nearbyInCorridor = bothInCorridor && lp && Math.abs(lp.x - displayPlayer.x) < 8 && Math.abs(lp.z - displayPlayer.z) < 8;
                // Ejected players vanish completely (no dead body)
                if (ejectedPlayers.has(p.id)) return null;

                const isVisible = p.id === localPlayerId
                  || (localRoom !== null && playerRoom !== null && playerRoom === localRoom)
                  || playerRoom === "Meeting Room"
                  || !!nearbyInCorridor;
                return (
                  <Suspense key={p.id} fallback={null}>
                    <CharacterModel
                      player={displayPlayer}
                      isLocal={p.id === localPlayerId}
                      characterModel={getCharacterForPlayer(index)}
                      visible={isVisible}
                      rugging={p.id === localPlayerId && isRugging}
                      showName={roleRevealed}
                      localPredictedRef={p.id === localPlayerId ? predictedPosRef : undefined}
                      localFacingRef={p.id === localPlayerId ? localFacingRef : undefined}
                    />
                  </Suspense>
                );
              });
            })()}
          </Canvas>

          {/* Mobile Joystick Placeholder */}
          <div className="absolute bottom-8 left-8 w-32 h-32 bg-white/10 rounded-full border-2 border-white/20 md:hidden flex items-center justify-center pointer-events-none">
            <span className="text-white/50 text-xs font-mono">USE WASD</span>
          </div>
        </div>

        {/* UI Panel (Right) */}
        <div className="w-full md:w-[350px] bg-[#0A0E1A] border-l-2 border-[#00D4FF]/30 flex flex-col z-10 absolute md:relative right-0 h-full transform transition-transform translate-x-full md:translate-x-0">
          {/* Header */}
          <div className="p-4 border-b border-gray-800 bg-[#112233]">
            <div className="flex justify-between items-center mb-2">
              <span className="font-bold text-white">PLAYERS</span>
              <span className={`px-2 py-1 text-xs font-bold rounded uppercase ${localRole === 'scammer' ? 'bg-[#FF2D78] text-white' : 'bg-[#14F195] text-black'}`}>
                {localRole}
              </span>
            </div>
            <div className="flex gap-2">
              {Object.values(gameState.players).map((p, index) => (
                <CharacterIcon
                  key={p.id}
                  modelId={getCharacterForPlayer(index)}
                  color={p.color}
                  size={36}
                  dead={knownDead.has(p.id)}
                  name={p.name}
                />
              ))}
            </div>
          </div>

          {/* Task Progress */}
          <div className="p-4 border-b border-gray-800">
            <div className="flex justify-between text-xs font-mono text-gray-400 mb-1">
              <span>TOTAL PROGRESS</span>
              <span>{Math.round(progressPercent)}%</span>
            </div>
            <div className="w-full h-4 bg-gray-800 rounded-full overflow-hidden border border-gray-700">
              <motion.div 
                className="h-full bg-[#14F195]"
                initial={{ width: 0 }}
                animate={{ width: `${progressPercent}%` }}
                transition={{ duration: 0.5 }}
              />
            </div>
          </div>

          {/* Task List */}
          <div className="p-4 flex-1 overflow-y-auto">
            <h3 className="font-bold text-white mb-4">YOUR TASKS</h3>
            {localRole === "scammer" ? (
              <div className="text-[#FF2D78] font-mono text-xs p-3 bg-[#FF2D78]/10 rounded border border-[#FF2D78]/30">
                Fake tasks to blend in. Your real goal is to RUG PULL everyone.
              </div>
            ) : (
              <ul className="space-y-3">
                {localPlayer?.tasks?.map(t => (
                  <li key={t.id} className="flex items-start gap-3">
                    <div className="flex flex-col items-center gap-1 mt-1">
                      <div className={`w-5 h-5 rounded border flex-shrink-0 flex items-center justify-center ${t.completed ? 'bg-[#14F195] border-[#14F195]' : 'border-gray-500'}`}>
                        {t.completed && <span className="text-black text-xs font-bold">✓</span>}
                      </div>
                      {!t.completed && (
                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color, boxShadow: `0 0 5px ${t.color}` }} />
                      )}
                    </div>
                    <div>
                      <div className={`font-bold ${t.completed ? 'text-gray-500 line-through' : 'text-white'}`}>{t.name}</div>
                      <div className="text-xs font-mono text-[#00D4FF]">{t.room}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Action Buttons */}
          <div className="p-4 grid grid-cols-2 gap-2 border-t border-gray-800 bg-[#112233]">
            {canTask && (
              <button 
                onClick={() => { setActiveTaskModal(taskToStart); setMovementFrozen(true); }}
                className="col-span-2 py-3 bg-[#14F195] text-black font-bold rounded hover:bg-opacity-80 active:scale-95 transition-all"
              >
                START TASK
              </button>
            )}
            
            {canReport && (
              <button
                onClick={() => {
                  const playerKeys = Object.keys(gameState.players);
                  const bodyIdx = playerKeys.indexOf(reportTarget);
                  if (bodyIdx >= 0) actions.reportBody(bodyIdx);
                }}
                className="col-span-2 py-3 bg-[#FF9900] text-black font-bold rounded hover:bg-opacity-80 active:scale-95 transition-all"
              >
                REPORT INCIDENT
              </button>
            )}
            
            {canRug && rugCooldown <= 0 && (
              <button
                onClick={() => {
                  const playerKeys = Object.keys(gameState.players);
                  const targetIdx = playerKeys.indexOf(rugTarget);
                  if (targetIdx >= 0 && rugTarget) actions.rugPull(targetIdx, new PublicKey(rugTarget));
                  setIsRugging(true);
                  setTimeout(() => setIsRugging(false), 1000);
                  setRugCooldown(30);
                  const interval = setInterval(() => {
                    setRugCooldown((prev) => {
                      if (prev <= 1) { clearInterval(interval); return 0; }
                      return prev - 1;
                    });
                  }, 1000);
                }}
                className="col-span-2 py-3 bg-[#FF2D78] text-white font-bold rounded hover:bg-opacity-80 active:scale-95 transition-all"
              >
                RUG PULL
              </button>
            )}
            {rugCooldown > 0 && localRole === "scammer" && (
              <div className="col-span-2 py-3 text-center text-[#FF2D78] font-mono text-sm border border-[#FF2D78]/30 rounded bg-[#FF2D78]/10">
                RUG COOLDOWN: {rugCooldown}s
              </div>
            )}
            
            {canEmergency && (
              <button
                onClick={() => actions.callEmergency()}
                className="col-span-2 py-3 bg-red-600 text-white font-bold rounded hover:bg-opacity-80 active:scale-95 transition-all border-2 border-red-400"
              >
                EMERGENCY MEETING
              </button>
            )}
            
            {!canTask && !canReport && !canRug && !canEmergency && (
              <div className="col-span-2 py-3 text-center text-gray-500 font-mono text-sm border border-gray-700 rounded bg-gray-900">
                NO ACTIONS AVAILABLE
              </div>
            )}
          </div>
        </div>
      </div>
    </KeyboardControls>
  );
}
