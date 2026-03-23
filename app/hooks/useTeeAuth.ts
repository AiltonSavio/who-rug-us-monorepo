"use client";

import { useState, useCallback, useRef } from "react";
import { PublicKey, Connection } from "@solana/web3.js";
import { getAuthToken } from "@magicblock-labs/ephemeral-rollups-sdk";
import { SOLANA_CONFIG } from "@/services/solana/config";

/**
 * Manages TEE auth token for reading private PER accounts.
 * Does NOT auto-authenticate — call authenticate() explicitly when needed
 * (e.g. when game starts) to avoid wallet popup on every page load.
 */
export function useTeeAuth(
  wallet: PublicKey | null,
  signMessage: ((message: Uint8Array) => Promise<Uint8Array>) | null
) {
  const [teeConnection, setTeeConnection] = useState<Connection | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const tokenRef = useRef<{ token: string; expiresAt: number } | null>(null);

  const authenticate = useCallback(async () => {
    if (!wallet || !signMessage || SOLANA_CONFIG.isLocal) return;

    // Skip if already authenticated and token not expired
    if (tokenRef.current && Date.now() < tokenRef.current.expiresAt) {
      return;
    }

    try {
      const result = await getAuthToken(
        SOLANA_CONFIG.teeRpcUrl,
        wallet,
        signMessage
      );
      tokenRef.current = result;

      const authedUrl = `${SOLANA_CONFIG.teeRpcUrl}?token=${result.token}`;
      const conn = new Connection(authedUrl, { commitment: "processed" });
      setTeeConnection(conn);
      setAuthenticated(true);

      console.log("TEE authenticated, token expires:", new Date(result.expiresAt).toLocaleTimeString());
    } catch (e) {
      console.error("TEE auth failed:", e);
      setAuthenticated(false);
    }
  }, [wallet, signMessage]);

  return { teeConnection, authenticated, authenticate };
}
