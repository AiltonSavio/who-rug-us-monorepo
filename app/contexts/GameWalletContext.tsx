"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from "react";
import {
  Keypair,
  Connection,
  PublicKey,
  Transaction,
  type SendOptions,
} from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { SOLANA_CONFIG } from "@/services/solana/config";

interface GameWalletContextValue {
  publicKey: PublicKey | null;
  connected: boolean;
  disconnect: () => void;
  sendTransaction: (
    tx: Transaction,
    connection: Connection,
    options?: SendOptions
  ) => Promise<string>;
  isBurner: boolean;
  createBurner: () => Promise<void>;
  isLocalnet: boolean;
}

const GameWalletCtx = createContext<GameWalletContextValue | null>(null);

export function GameWalletProvider({ children }: { children: ReactNode }) {
  const adapter = useWallet();
  // Burner wallet lives in memory only — each tab gets its own
  const [burnerKp, setBurnerKp] = useState<Keypair | null>(null);
  const [burnerConnected, setBurnerConnected] = useState(false);

  const createBurner = useCallback(async () => {
    // Always generate a fresh keypair — never reuse across tabs
    const kp = Keypair.generate();

    // Airdrop
    const connection = new Connection(SOLANA_CONFIG.rpcUrl);
    const sig = await connection.requestAirdrop(kp.publicKey, 10_000_000_000);
    await connection.confirmTransaction(sig, "confirmed");

    setBurnerKp(kp);
    setBurnerConnected(true);
  }, []);

  const disconnectBurner = useCallback(() => {
    setBurnerKp(null);
    setBurnerConnected(false);
  }, []);

  const value = useMemo<GameWalletContextValue>(() => {
    if (burnerConnected && burnerKp) {
      return {
        publicKey: burnerKp.publicKey,
        connected: true,
        disconnect: disconnectBurner,
        sendTransaction: async (tx, connection, options) => {
          tx.feePayer = burnerKp.publicKey;
          if (!tx.recentBlockhash) {
            const { blockhash } = await connection.getLatestBlockhash();
            tx.recentBlockhash = blockhash;
          }
          tx.sign(burnerKp);
          return connection.sendRawTransaction(tx.serialize(), {
            skipPreflight: true,
            ...options,
          });
        },
        isBurner: true,
        createBurner,
        isLocalnet: SOLANA_CONFIG.isLocal,
      };
    }

    return {
      publicKey: adapter.publicKey,
      connected: adapter.connected,
      disconnect: () => adapter.disconnect(),
      sendTransaction: async (tx, connection, options) => {
        return adapter.sendTransaction(tx, connection, options);
      },
      isBurner: false,
      createBurner,
      isLocalnet: SOLANA_CONFIG.isLocal,
    };
  }, [adapter, burnerKp, burnerConnected, createBurner, disconnectBurner]);

  return (
    <GameWalletCtx.Provider value={value}>{children}</GameWalletCtx.Provider>
  );
}

export function useGameWallet() {
  const ctx = useContext(GameWalletCtx);
  if (!ctx)
    throw new Error("useGameWallet must be inside GameWalletProvider");
  return ctx;
}
