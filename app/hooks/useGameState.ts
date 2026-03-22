"use client";

import { useState, useEffect, useMemo } from "react";
import { PublicKey, Connection } from "@solana/web3.js";
import { Program, AnchorProvider, type Idl } from "@coral-xyz/anchor";
import { useGameMatch, type GameState, type Task } from "./useGameMatch";
import { usePlayerSecret, type PlayerSecretData } from "./usePlayerSecret";
import { useSolanaConnection } from "@/contexts/SolanaConnectionContext";
import { SOLANA_CONFIG } from "@/services/solana/config";
import { findPlayerSecretPda } from "@/services/solana/pda";
import idlJson from "@/services/solana/idl.json";

export interface Player {
  id: string;
  name: string;
  color: string;
  role: string;
  isAlive: boolean;
  x: number;
  z: number;
  facing: number;
  hasVoted: boolean;
  hasCalledEmergency: boolean;
  votedFor: string;
  tasks: Task[];
  colorIndex: number;
  sessionSigner: string;
}

export interface MergedGameState {
  phase: string;
  players: Record<string, Player>;
  totalTasks: number;
  completedTasks: number;
  meetingTimer: number;
  meetingReason: string;
  winner: string;
  ejectedPlayerId: string;
  matchId: number;
  meetingStartSlot: number;
}

function getRoleString(role: any): string {
  if (role.scammer !== undefined) return "scammer";
  if (role.fren !== undefined) return "fren";
  return "unassigned";
}

function useAllPlayerSecrets(matchId: number | null, phase: string | null, playerWallets: string[], isLegacy: boolean) {
  const { erConnection } = useSolanaConnection();
  const [allSecrets, setAllSecrets] = useState<Record<string, string>>({});

  useEffect(() => {
    if (matchId === null || phase !== "ended" || playerWallets.length === 0 || isLegacy) return;
    const connection = SOLANA_CONFIG.isLocal ? erConnection : new Connection(SOLANA_CONFIG.teeRpcUrl);
    const provider = new AnchorProvider(connection,
      { publicKey: PublicKey.default, signTransaction: async (tx) => tx, signAllTransactions: async (txs) => txs } as any,
      { commitment: "processed" });
    const program = new Program(idlJson as Idl, provider) as any;

    const fetchAll = async () => {
      const result: Record<string, string> = {};
      for (const walletStr of playerWallets) {
        try {
          const [pda] = findPlayerSecretPda(matchId, new PublicKey(walletStr));
          const info = await connection.getAccountInfo(pda);
          if (info) { result[walletStr] = getRoleString(program.coder.accounts.decode("playerSecret", info.data).role); }
        } catch { result[walletStr] = "unknown"; }
      }
      setAllSecrets(result);
    };
    fetchAll();
  }, [matchId, phase, playerWallets.join(","), erConnection, isLegacy]);

  return allSecrets;
}

export function useGameState(matchId: number | null, wallet: PublicKey | null) {
  const { gameState, isErActive } = useGameMatch(matchId);
  const isLegacy = gameState?.isLegacy ?? false;

  // Only use PlayerSecret hook in PER mode
  const { secretData } = usePlayerSecret(isLegacy ? null : matchId, isLegacy ? null : wallet);

  const playerWallets = useMemo(() => (gameState ? Object.keys(gameState.players) : []), [gameState]);
  const allSecrets = useAllPlayerSecrets(matchId, gameState?.phase ?? null, playerWallets, isLegacy);

  const mergedState = useMemo((): MergedGameState | null => {
    if (!gameState) return null;

    const walletStr = wallet?.toBase58() || "";
    const players: Record<string, Player> = {};
    let totalTasks = 0;
    let completedTasks = 0;

    if (isLegacy) {
      // Legacy: all data in GameMatch
      totalTasks = gameState.totalTasks;
      completedTasks = gameState.completedTasks;
      Object.values(gameState.players).forEach((pub) => {
        players[pub.id] = {
          id: pub.id, name: pub.name, color: pub.color,
          role: pub.role || "unknown", isAlive: pub.isAlive,
          x: pub.x ?? 0, z: pub.z ?? 0, facing: pub.facing ?? 0,
          hasVoted: pub.hasVoted, hasCalledEmergency: pub.hasCalledEmergency,
          votedFor: pub.votedFor || "", tasks: pub.tasks || [],
          colorIndex: pub.colorIndex, sessionSigner: pub.sessionSigner,
        };
      });
    } else {
      // PER: positions in GameMatch, role/tasks/votes in PlayerSecret
      const isEnded = gameState.phase === "ended";
      const playerEntries = Object.values(gameState.players);

      playerEntries.forEach((pub, i) => {
        const isMe = pub.id === walletStr;

        let role: string;
        if (isEnded && allSecrets[pub.id]) { role = allSecrets[pub.id]; }
        else if (isMe && secretData) { role = secretData.role; }
        else { role = "unknown"; }

        const tasks = isMe && secretData ? secretData.tasks : [];
        const votedFor = isMe && secretData
          ? (secretData.votedFor === 5 ? "skip" : secretData.votedFor >= 0 ? playerEntries[secretData.votedFor]?.id || "" : "")
          : "";

        if (isMe && secretData && secretData.role === "fren") {
          totalTasks += secretData.tasks.length;
          completedTasks += secretData.tasks.filter((t) => t.completed).length;
        }

        players[pub.id] = {
          id: pub.id, name: pub.name, color: pub.color, role, isAlive: pub.isAlive,
          x: pub.x ?? 0, z: pub.z ?? 0, facing: pub.facing ?? 0,
          hasVoted: pub.hasVoted, hasCalledEmergency: pub.hasCalledEmergency,
          votedFor, tasks, colorIndex: pub.colorIndex, sessionSigner: pub.sessionSigner,
        };
      });
    }

    return {
      phase: gameState.phase, players, totalTasks, completedTasks,
      meetingTimer: 0, meetingReason: gameState.meetingReason, winner: gameState.winner,
      ejectedPlayerId: gameState.ejectedPlayerId, matchId: gameState.matchId, meetingStartSlot: gameState.meetingStartSlot,
    };
  }, [gameState, secretData, wallet, allSecrets, isLegacy]);

  return { gameState: mergedState, isErActive };
}
