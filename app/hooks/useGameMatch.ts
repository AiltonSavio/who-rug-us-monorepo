"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { Program, AnchorProvider, type Idl } from "@coral-xyz/anchor";
import { useSolanaConnection } from "@/contexts/SolanaConnectionContext";
import { SOLANA_CONFIG, COLORS, TASK_NAMES, TASK_ROOM_MAP, TASK_COLORS } from "@/services/solana/config";
import { findGameMatchPda, findMatchQueuePda } from "@/services/solana/pda";
import idlJson from "@/services/solana/idl.json";

// Types matching the existing GameClient expectations
export interface Task {
  id: string;
  name: string;
  room: string;
  completed: boolean;
  x: number;
  z: number;
  color: string;
}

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

export interface GameState {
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

function getPhaseString(phase: any): string {
  if (phase.lobby !== undefined) return "lobby";
  if (phase.playing !== undefined) return "playing";
  if (phase.voting !== undefined) return "voting";
  if (phase.ended !== undefined) return "ended";
  return "lobby";
}

function getRoleString(role: any): string {
  if (role.scammer !== undefined) return "scammer";
  if (role.fren !== undefined) return "fren";
  return "unassigned";
}

function getWinnerString(winner: any): string {
  if (winner.frens !== undefined) return "frens";
  if (winner.scammer !== undefined) return "scammer";
  return "";
}

function decodeGameMatch(data: any): GameState | null {
  if (!data) return null;

  const players: Record<string, Player> = {};
  let totalTasks = 0;
  let completedTasks = 0;

  data.players.forEach((p: any, i: number) => {
    const wallet = p.wallet.toBase58();
    const role = getRoleString(p.role);
    const playerTasks: Task[] = p.tasks.map((t: any, ti: number) => {
      const taskName = TASK_NAMES[t.taskIndex] || `Task ${t.taskIndex}`;
      const room = TASK_ROOM_MAP[t.taskIndex] || "Unknown";
      const task: Task = {
        id: `t-${wallet}-${ti}`,
        name: taskName,
        room,
        completed: t.completed,
        x: t.x / 10,
        z: t.z / 10,
        color: TASK_COLORS[room] || "#FFFFFF",
      };
      if (role === "fren") {
        totalTasks++;
        if (t.completed) completedTasks++;
      }
      return task;
    });

    players[wallet] = {
      id: wallet,
      name: p.name,
      color: COLORS[p.colorIndex] || "#FFFFFF",
      role,
      isAlive: p.isAlive,
      x: p.x / 10,
      z: p.z / 10,
      facing: p.facing / 100,
      hasVoted: p.hasVoted,
      hasCalledEmergency: p.hasCalledEmergency,
      votedFor: p.votedFor === 5 ? "skip" : p.votedFor >= 0 ? data.players[p.votedFor]?.wallet.toBase58() || "" : "",
      tasks: playerTasks,
      colorIndex: p.colorIndex,
      sessionSigner: p.sessionSigner.toBase58(),
    };
  });

  const ejectedIdx = data.ejectedPlayerIndex;
  const ejectedPlayerId =
    ejectedIdx >= 0 && ejectedIdx < data.players.length
      ? data.players[ejectedIdx].wallet.toBase58()
      : "";

  return {
    phase: getPhaseString(data.phase),
    players,
    totalTasks,
    completedTasks,
    meetingTimer: 0, // computed client-side
    meetingReason: data.meetingReason,
    winner: getWinnerString(data.winner),
    ejectedPlayerId,
    matchId: Number(data.matchId),
    meetingStartSlot: Number(data.meetingStartSlot),
  };
}

export function useGameMatch(matchId: number | null) {
  const { erConnection, baseConnection } = useSolanaConnection();
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [isErActive, setIsErActive] = useState(false);

  useEffect(() => {
    if (matchId === null) return;

    const [matchPda] = findGameMatchPda(matchId);
    let cancelled = false;
    let delegated = false;
    let erSubId: number | null = null;
    let baseSubId: number | null = null;

    const provider = new AnchorProvider(
      baseConnection,
      { publicKey: PublicKey.default, signTransaction: async (tx) => tx, signAllTransactions: async (txs) => txs } as any,
      { commitment: "processed" }
    );
    const program = new Program(idlJson as Idl, provider) as any;

    const tryDecode = (data: Buffer | Uint8Array) => {
      try {
        const decoded = program.coder.accounts.decode("gameMatch", data);
        const state = decodeGameMatch(decoded);
        if (!cancelled && state) {
          setGameState(state);
        }
      } catch (e) {
        console.error("Failed to decode GameMatch:", e);
      }
    };

    const DELEGATION_PROGRAM = "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh";

    // Subscribe on base layer for lobby updates
    baseSubId = baseConnection.onAccountChange(
      matchPda,
      (accountInfo) => {
        if (accountInfo.owner.toBase58() === DELEGATION_PROGRAM) {
          // Account just got delegated — switch to ER
          if (!delegated) {
            delegated = true;
            startErSubscription();
          }
          return;
        }
        tryDecode(accountInfo.data);
      },
      "processed"
    );

    // Initial fetch from base layer
    const initFetch = async () => {
      try {
        const info = await baseConnection.getAccountInfo(matchPda);
        if (!info || cancelled) return;
        if (info.owner.toBase58() === DELEGATION_PROGRAM) {
          delegated = true;
          startErSubscription();
        } else {
          tryDecode(info.data);
        }
      } catch {}
    };

    function startErSubscription() {
      if (erSubId !== null || cancelled) return;

      // Subscribe to ER for real-time gameplay updates
      erSubId = erConnection.onAccountChange(
        matchPda,
        (accountInfo) => {
          tryDecode(accountInfo.data);
          if (!cancelled) setIsErActive(true);
        },
        "processed"
      );

      // Immediate fetch from ER + poll as fallback
      const fetchFromEr = () => {
        erConnection.getAccountInfo(matchPda).then((info) => {
          if (info && !cancelled) setIsErActive(true);
          if (info && !cancelled) tryDecode(info.data);
        }).catch(() => {});
      };
      fetchFromEr();
      // Poll ER every 500ms as fallback in case WS subscription is slow to start
      const erPollInterval = setInterval(() => {
        if (cancelled) { clearInterval(erPollInterval); return; }
        fetchFromEr();
      }, 500);
      // Stop polling after 5s (WS should be active by then)
      setTimeout(() => clearInterval(erPollInterval), 5000);
    }

    initFetch();

    return () => {
      cancelled = true;
      if (baseSubId !== null) {
        baseConnection.removeAccountChangeListener(baseSubId);
      }
      if (erSubId !== null) {
        erConnection.removeAccountChangeListener(erSubId);
      }
    };
  }, [matchId, baseConnection, erConnection]);

  return { gameState, isErActive };
}

export function useMatchQueue() {
  const { baseConnection } = useSolanaConnection();
  const programRef = useRef<Program | null>(null);

  useEffect(() => {
    const provider = new AnchorProvider(
      baseConnection,
      { publicKey: PublicKey.default, signTransaction: async (tx) => tx, signAllTransactions: async (txs) => txs } as any,
      { commitment: "processed" }
    );
    programRef.current = new Program(idlJson as Idl, provider);
  }, [baseConnection]);

  const fetchQueue = useCallback(async () => {
    if (!programRef.current) return null;
    const [queuePda] = findMatchQueuePda();
    try {
      return await programRef.current.account.matchQueue.fetch(queuePda);
    } catch {
      return null;
    }
  }, []);

  return { fetchQueue };
}
