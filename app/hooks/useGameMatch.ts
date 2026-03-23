"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { Program, AnchorProvider, type Idl } from "@coral-xyz/anchor";
import { useSolanaConnection } from "@/contexts/SolanaConnectionContext";
import { SOLANA_CONFIG, COLORS, TASK_NAMES, TASK_ROOM_MAP, TASK_COLORS } from "@/services/solana/config";
import { pushTxEntry } from "./useTxFeed";
import { findGameMatchPda, findMatchQueuePda } from "@/services/solana/pda";
import idlJson from "@/services/solana/idl.json";

export interface Task {
  id: string;
  name: string;
  room: string;
  completed: boolean;
  x: number;
  z: number;
  color: string;
}

// Unified player data from GameMatch — includes all fields that may or may not be present
// Both modes have positions (x, z, facing). Legacy also has role/tasks/votedFor.
export interface PublicPlayer {
  id: string;
  name: string;
  color: string;
  isAlive: boolean;
  hasVoted: boolean;
  hasCalledEmergency: boolean;
  colorIndex: number;
  sessionSigner: string;
  x: number;
  z: number;
  facing: number;
  // Legacy-only
  role?: string;
  votedFor?: string;
  tasks?: Task[];
}

export interface GameState {
  phase: string;
  players: Record<string, PublicPlayer>;
  meetingTimer: number;
  meetingReason: string;
  winner: string;
  ejectedPlayerId: string;
  matchId: number;
  meetingStartSlot: number;
  // Whether the decoded data has legacy fields (role, position, tasks in GameMatch)
  isLegacy: boolean;
  // Legacy-only: total/completed task counts
  totalTasks: number;
  completedTasks: number;
}

function getPhaseString(phase: any): string {
  if (phase.lobby !== undefined) return "lobby";
  if (phase.playing !== undefined) return "playing";
  if (phase.voting !== undefined) return "voting";
  if (phase.ended !== undefined) return "ended";
  return "lobby";
}

function getRoleString(role: any): string {
  if (!role) return "unknown";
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

  const players: Record<string, PublicPlayer> = {};
  let totalTasks = 0;
  let completedTasks = 0;

  // Detect if this is legacy mode by checking for the `role` field on first player
  const isLegacy = data.players.length > 0 && data.players[0].role !== undefined;

  data.players.forEach((p: any, i: number) => {
    const wallet = p.wallet.toBase58();

    const player: PublicPlayer = {
      id: wallet,
      name: p.name,
      color: COLORS[p.colorIndex] || "#FFFFFF",
      isAlive: p.isAlive,
      hasVoted: p.hasVoted,
      hasCalledEmergency: p.hasCalledEmergency,
      colorIndex: p.colorIndex,
      sessionSigner: p.sessionSigner.toBase58(),
      // Positions are in both legacy and PER modes
      x: p.x !== undefined ? p.x / 10 : 0,
      z: p.z !== undefined ? p.z / 10 : 0,
      facing: p.facing !== undefined ? p.facing / 100 : 0,
    };

    if (isLegacy) {
      const role = getRoleString(p.role);
      player.role = role;
      player.votedFor = p.votedFor === 5 ? "skip" : p.votedFor >= 0 ? data.players[p.votedFor]?.wallet.toBase58() || "" : "";

      const playerTasks: Task[] = (p.tasks || []).map((t: any, ti: number) => {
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
      player.tasks = playerTasks;
    }

    players[wallet] = player;
  });

  const ejectedIdx = data.ejectedPlayerIndex;
  const ejectedPlayerId =
    ejectedIdx >= 0 && ejectedIdx < data.players.length
      ? data.players[ejectedIdx].wallet.toBase58()
      : "";

  return {
    phase: getPhaseString(data.phase),
    players,
    meetingTimer: 0,
    meetingReason: data.meetingReason,
    winner: getWinnerString(data.winner),
    ejectedPlayerId,
    matchId: Number(data.matchId),
    meetingStartSlot: Number(data.meetingStartSlot),
    isLegacy,
    totalTasks,
    completedTasks,
  };
}

export function useGameMatch(matchId: number | null) {
  const { erConnection, baseConnection } = useSolanaConnection();
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [isErActive, setIsErActive] = useState(false);

  useEffect(() => {
    if (matchId === null) {
      setGameState(null);
      setIsErActive(false);
      return;
    }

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

    baseSubId = baseConnection.onAccountChange(
      matchPda,
      (accountInfo) => {
        if (accountInfo.owner.toBase58() === DELEGATION_PROGRAM) {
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

      let erUpdateCount = 0;
      erSubId = erConnection.onAccountChange(
        matchPda,
        (accountInfo) => {
          tryDecode(accountInfo.data);
          if (!cancelled) setIsErActive(true);
          // Push to tx feed (throttle to ~2/sec to avoid flood)
          erUpdateCount++;
          if (erUpdateCount % 5 === 0) {
            const randomSig = Array.from(crypto.getRandomValues(new Uint8Array(32)))
              .map(b => b.toString(16).padStart(2, "0")).join("");
            pushTxEntry({ sig: randomSig, playerColor: "#888888", playerName: "ER", type: "in" });
          }
        },
        "processed"
      );

      const fetchFromEr = () => {
        erConnection.getAccountInfo(matchPda).then((info) => {
          if (info && !cancelled) setIsErActive(true);
          if (info && !cancelled) tryDecode(info.data);
        }).catch(() => {});
      };
      fetchFromEr();
      const erPollInterval = setInterval(() => {
        if (cancelled) { clearInterval(erPollInterval); return; }
        fetchFromEr();
      }, 500);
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
