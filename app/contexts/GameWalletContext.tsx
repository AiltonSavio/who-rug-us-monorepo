"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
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
  signAllTransactions: (txs: Transaction[]) => Promise<Transaction[]>;
  signMessage: ((message: Uint8Array) => Promise<Uint8Array>) | null;
  isBurner: boolean;
  createBurner: () => Promise<void>;
  isLocalnet: boolean;
}

const GameWalletCtx = createContext<GameWalletContextValue | null>(null);

export function GameWalletProvider({ children }: { children: ReactNode }) {
  const adapter = useWallet();
  // Burner wallet persists in sessionStorage (per-tab, survives reloads, gone on tab close)
  const [burnerKp, setBurnerKp] = useState<Keypair | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const stored = sessionStorage.getItem("who-rug-us-burner");
      if (stored) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(stored)));
    } catch {}
    return null;
  });
  const [burnerConnected, setBurnerConnected] = useState(() => {
    if (typeof window === "undefined") return false;
    return sessionStorage.getItem("who-rug-us-burner") !== null;
  });

  const createBurner = useCallback(async () => {
    const kp = Keypair.generate();

    const connection = new Connection(SOLANA_CONFIG.rpcUrl);

    if (SOLANA_CONFIG.isLocal) {
      // Localnet: airdrop from local faucet
      const sig = await connection.requestAirdrop(kp.publicKey, 10_000_000_000);
      await connection.confirmTransaction(sig, "confirmed");
    } else {
      // Devnet: prompt user to fund manually
      const pubkey = kp.publicKey.toBase58();
      window.prompt(
        "Fund this burner wallet with devnet SOL, then click OK:\n\n" +
        "solana transfer " + pubkey + " 1 --allow-unfunded-recipient\n\n" +
        "Pubkey (copied to clipboard):",
        pubkey
      );
      // Wait for funding
      let funded = false;
      for (let i = 0; i < 30; i++) {
        const bal = await connection.getBalance(kp.publicKey);
        if (bal > 0) { funded = true; break; }
        await new Promise(r => setTimeout(r, 2000));
      }
      if (!funded) throw new Error("Burner wallet not funded after 60s");
    }

    sessionStorage.setItem("who-rug-us-burner", JSON.stringify(Array.from(kp.secretKey)));
    setBurnerKp(kp);
    setBurnerConnected(true);
  }, []);

  const disconnectBurner = useCallback(() => {
    sessionStorage.removeItem("who-rug-us-burner");
    setBurnerKp(null);
    setBurnerConnected(false);
  }, []);

  // Log burner wallet info on connect
  useEffect(() => {
    if (burnerConnected && burnerKp) {
      const pk = burnerKp.publicKey.toBase58();
      const conn = new Connection(SOLANA_CONFIG.rpcUrl);
      conn.getBalance(burnerKp.publicKey).then((bal) => {
        console.log(`🔑 Burner wallet: ${pk}`);
        console.log(`💰 Balance: ${(bal / 1e9).toFixed(4)} SOL`);
      }).catch(() => {
        console.log(`🔑 Burner wallet: ${pk}`);
        console.log(`💰 Balance: unknown`);
      });
    }
  }, [burnerConnected, burnerKp]);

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
        signAllTransactions: async (txs) => {
          for (const tx of txs) {
            tx.feePayer = burnerKp.publicKey;
            tx.sign(burnerKp);
          }
          return txs;
        },
        signMessage: async (message: Uint8Array) => {
          const nacl = await import("tweetnacl");
          return nacl.sign.detached(message, burnerKp.secretKey);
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
      signAllTransactions: async (txs) => {
        if (adapter.signAllTransactions) {
          return adapter.signAllTransactions(txs);
        }
        throw new Error("Wallet does not support signAllTransactions");
      },
      signMessage: adapter.signMessage ? (msg: Uint8Array) => adapter.signMessage!(msg) : null,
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
