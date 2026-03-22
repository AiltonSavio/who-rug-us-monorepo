"use client";

import { useState, useCallback, useMemo } from "react";
import {
  Keypair,
  Connection,
  PublicKey,
  Transaction,
  VersionedTransaction,
  SendOptions,
} from "@solana/web3.js";
import { SOLANA_CONFIG } from "@/services/solana/config";

const STORAGE_KEY = "who-rug-us-burner-wallet";

function loadBurnerKeypair(): Keypair | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(stored)));
    }
  } catch {}
  return null;
}

function saveBurnerKeypair(kp: Keypair) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(kp.secretKey)));
}

export interface BurnerWallet {
  publicKey: PublicKey;
  connected: boolean;
  connect: () => Promise<void>;
  disconnect: () => void;
  sendTransaction: (
    tx: Transaction | VersionedTransaction,
    connection: Connection,
    options?: SendOptions
  ) => Promise<string>;
  signTransaction: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
  signAllTransactions: <T extends Transaction | VersionedTransaction>(txs: T[]) => Promise<T[]>;
}

export function useBurnerWallet(): {
  burnerWallet: BurnerWallet | null;
  createBurner: () => Promise<void>;
  isAvailable: boolean;
} {
  const isAvailable = SOLANA_CONFIG.isLocal;
  const [keypair, setKeypair] = useState<Keypair | null>(loadBurnerKeypair);
  const [connected, setConnected] = useState(!!keypair);

  const createBurner = useCallback(async () => {
    // Generate new keypair
    const kp = Keypair.generate();
    saveBurnerKeypair(kp);

    // Airdrop SOL
    const connection = new Connection(SOLANA_CONFIG.rpcUrl);
    const sig = await connection.requestAirdrop(kp.publicKey, 10_000_000_000); // 10 SOL
    await connection.confirmTransaction(sig, "confirmed");

    setKeypair(kp);
    setConnected(true);
  }, []);

  const burnerWallet = useMemo<BurnerWallet | null>(() => {
    if (!keypair || !connected) return null;

    return {
      publicKey: keypair.publicKey,
      connected: true,
      connect: async () => {},
      disconnect: () => {
        localStorage.removeItem(STORAGE_KEY);
        setKeypair(null);
        setConnected(false);
      },
      sendTransaction: async (tx, connection, options) => {
        if (tx instanceof Transaction) {
          tx.feePayer = keypair.publicKey;
          if (!tx.recentBlockhash) {
            const { blockhash } = await connection.getLatestBlockhash();
            tx.recentBlockhash = blockhash;
          }
          tx.sign(keypair);
          return connection.sendRawTransaction(tx.serialize(), {
            skipPreflight: true,
            ...options,
          });
        }
        throw new Error("VersionedTransaction not supported by burner wallet");
      },
      signTransaction: async (tx) => {
        if (tx instanceof Transaction) {
          tx.feePayer = keypair.publicKey;
          if (!tx.recentBlockhash) {
            const connection = new Connection(SOLANA_CONFIG.rpcUrl);
            const { blockhash } = await connection.getLatestBlockhash();
            tx.recentBlockhash = blockhash;
          }
          tx.sign(keypair);
        }
        return tx;
      },
      signAllTransactions: async (txs) => {
        for (const tx of txs) {
          if (tx instanceof Transaction) {
            tx.feePayer = keypair.publicKey;
            if (!tx.recentBlockhash) {
              const connection = new Connection(SOLANA_CONFIG.rpcUrl);
              const { blockhash } = await connection.getLatestBlockhash();
              tx.recentBlockhash = blockhash;
            }
            tx.sign(keypair);
          }
        }
        return txs;
      },
    };
  }, [keypair, connected]);

  return { burnerWallet, createBurner, isAvailable };
}
