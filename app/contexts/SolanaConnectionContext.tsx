"use client";

import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { Connection } from "@solana/web3.js";
import { SOLANA_CONFIG } from "@/services/solana/config";

interface SolanaConnectionContextValue {
  baseConnection: Connection;
  erConnection: Connection;
}

const SolanaConnectionCtx = createContext<SolanaConnectionContextValue | null>(
  null
);

export function SolanaConnectionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const value = useMemo(() => {
    const baseConnection = new Connection(SOLANA_CONFIG.rpcUrl, {
      commitment: SOLANA_CONFIG.commitment,
    });
    const erConnection = new Connection(SOLANA_CONFIG.erRpcUrl, {
      commitment: SOLANA_CONFIG.erCommitment,
      wsEndpoint: SOLANA_CONFIG.erWsUrl,
    });
    return { baseConnection, erConnection };
  }, []);

  return (
    <SolanaConnectionCtx.Provider value={value}>
      {children}
    </SolanaConnectionCtx.Provider>
  );
}

export function useSolanaConnection() {
  const ctx = useContext(SolanaConnectionCtx);
  if (!ctx) throw new Error("useSolanaConnection must be inside SolanaConnectionProvider");
  return ctx;
}
