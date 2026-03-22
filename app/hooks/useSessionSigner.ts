"use client";

import { useState } from "react";
import { Keypair } from "@solana/web3.js";

const STORAGE_KEY = "who-rug-us-session-signer";

export function loadSessionSignerFromStorage(): Keypair | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(stored)));
    }
  } catch {}
  return null;
}

export function saveSessionSignerToStorage(kp: Keypair) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(kp.secretKey)));
}

export function useSessionSigner() {
  const [sessionSigner, setSessionSigner] = useState<Keypair | null>(null);
  return { sessionSigner, setSessionSigner };
}
