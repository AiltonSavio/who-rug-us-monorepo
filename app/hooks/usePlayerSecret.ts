"use client";

import { useState, useEffect } from "react";
import { PublicKey, Connection } from "@solana/web3.js";
import { Program, AnchorProvider, type Idl } from "@coral-xyz/anchor";
import { useSolanaConnection } from "@/contexts/SolanaConnectionContext";
import { SOLANA_CONFIG, TASK_NAMES, TASK_ROOM_MAP, TASK_COLORS } from "@/services/solana/config";
import { findPlayerSecretPda } from "@/services/solana/pda";
import idlJson from "@/services/solana/idl.json";
import type { Task } from "./useGameMatch";

export interface PlayerSecretData {
  role: string;
  votedFor: number;
  tasks: Task[];
}

function getRoleString(role: any): string {
  if (role.scammer !== undefined) return "scammer";
  if (role.fren !== undefined) return "fren";
  return "unassigned";
}

function decodePlayerSecret(data: any, wallet: string): PlayerSecretData | null {
  if (!data) return null;

  const role = getRoleString(data.role);
  const tasks: Task[] = data.tasks.map((t: any, ti: number) => {
    const taskName = TASK_NAMES[t.taskIndex] || `Task ${t.taskIndex}`;
    const room = TASK_ROOM_MAP[t.taskIndex] || "Unknown";
    return {
      id: `t-${wallet}-${ti}`,
      name: taskName,
      room,
      completed: t.completed,
      x: t.x / 10,
      z: t.z / 10,
      color: TASK_COLORS[room] || "#FFFFFF",
    };
  });

  return { role, votedFor: data.votedFor, tasks };
}

/**
 * Read own PlayerSecret. Uses TEE authenticated connection on devnet (PER),
 * falls back to ER connection on localnet or if TEE auth unavailable.
 */
export function usePlayerSecret(
  matchId: number | null,
  wallet: PublicKey | null,
  teeConnection?: Connection | null
) {
  const { erConnection } = useSolanaConnection();
  const [secretData, setSecretData] = useState<PlayerSecretData | null>(null);

  useEffect(() => {
    if (matchId === null || !wallet) return;

    const [secretPda] = findPlayerSecretPda(matchId, wallet);
    let cancelled = false;
    let subId: number | null = null;

    // Use TEE connection if authenticated, otherwise fall back to ER
    const connection = teeConnection || erConnection;

    const provider = new AnchorProvider(
      connection,
      { publicKey: PublicKey.default, signTransaction: async (tx) => tx, signAllTransactions: async (txs) => txs } as any,
      { commitment: "processed" }
    );
    const program = new Program(idlJson as Idl, provider) as any;

    const tryDecode = (data: Buffer | Uint8Array) => {
      try {
        const decoded = program.coder.accounts.decode("playerSecret", data);
        const result = decodePlayerSecret(decoded, wallet.toBase58());
        if (!cancelled && result) {
          setSecretData(result);
        }
      } catch (e) {
        // Account may not exist yet
      }
    };

    subId = connection.onAccountChange(
      secretPda,
      (accountInfo) => tryDecode(accountInfo.data),
      "processed"
    );

    connection.getAccountInfo(secretPda).then((info) => {
      if (info && !cancelled) tryDecode(info.data);
    }).catch(() => {});

    return () => {
      cancelled = true;
      if (subId !== null) {
        connection.removeAccountChangeListener(subId);
      }
    };
  }, [matchId, wallet, erConnection, teeConnection]);

  return { secretData };
}
