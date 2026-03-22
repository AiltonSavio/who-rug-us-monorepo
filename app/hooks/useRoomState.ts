"use client";

import { useState, useEffect } from "react";
import { PublicKey, Connection } from "@solana/web3.js";
import { Program, AnchorProvider, type Idl } from "@coral-xyz/anchor";
import { useSolanaConnection } from "@/contexts/SolanaConnectionContext";
import { SOLANA_CONFIG } from "@/services/solana/config";
import { findRoomStatePda, findCorridorStatePda } from "@/services/solana/pda";
import idlJson from "@/services/solana/idl.json";

export interface RoomPlayerPos {
  wallet: string;
  x: number;
  z: number;
  facing: number;
}

export interface RoomStateData {
  roomIndex: number;
  players: RoomPlayerPos[];
}

function decodeRoomState(data: any): RoomStateData | null {
  if (!data) return null;
  return {
    roomIndex: data.roomIndex,
    players: data.players.map((p: any) => ({
      wallet: p.wallet.toBase58(),
      x: p.x / 10,
      z: p.z / 10,
      facing: p.facing / 100,
    })),
  };
}

function decodeCorridorState(data: any): RoomStateData | null {
  if (!data) return null;
  return {
    roomIndex: -1,
    players: data.players.map((p: any) => ({
      wallet: p.wallet.toBase58(),
      x: p.x / 10,
      z: p.z / 10,
      facing: p.facing / 100,
    })),
  };
}

/**
 * Subscribe to a specific room's state for position data.
 * roomIndex: 0-5 = game rooms, 6 = meeting room, -1 = corridor
 */
export function useRoomState(matchId: number | null, roomIndex: number | null) {
  const { erConnection } = useSolanaConnection();
  const [roomState, setRoomState] = useState<RoomStateData | null>(null);

  useEffect(() => {
    if (matchId === null || roomIndex === null) return;

    const isCorridor = roomIndex === -1;
    const [pda] = isCorridor
      ? findCorridorStatePda(matchId)
      : findRoomStatePda(matchId, roomIndex);

    let cancelled = false;
    let subId: number | null = null;

    const connection = SOLANA_CONFIG.isLocal
      ? erConnection
      : new Connection(SOLANA_CONFIG.teeRpcUrl);

    const provider = new AnchorProvider(
      connection,
      { publicKey: PublicKey.default, signTransaction: async (tx) => tx, signAllTransactions: async (txs) => txs } as any,
      { commitment: "processed" }
    );
    const program = new Program(idlJson as Idl, provider) as any;

    const accountType = isCorridor ? "corridorState" : "roomState";

    const tryDecode = (data: Buffer | Uint8Array) => {
      try {
        const decoded = program.coder.accounts.decode(accountType, data);
        const result = isCorridor
          ? decodeCorridorState(decoded)
          : decodeRoomState(decoded);
        if (!cancelled && result) {
          setRoomState(result);
        }
      } catch (e) {
      }
    };

    subId = connection.onAccountChange(
      pda,
      (accountInfo) => tryDecode(accountInfo.data),
      "processed"
    );

    connection.getAccountInfo(pda).then((info) => {
      if (info && !cancelled) tryDecode(info.data);
    }).catch(() => {});

    return () => {
      cancelled = true;
      if (subId !== null) {
        connection.removeAccountChangeListener(subId);
      }
    };
  }, [matchId, roomIndex, erConnection]);

  return { roomState };
}
