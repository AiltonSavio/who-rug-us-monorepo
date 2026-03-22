"use client";

import { useState, useEffect, useCallback, useRef } from "react";

export interface TxEntry {
  id: number;
  sig: string;
  playerColor: string;
  playerName: string;
  type: "out" | "in"; // out = sent tx, in = received account update
  pingMs?: number;
  timestamp: number;
}

const MAX_ENTRIES = 8;
let nextId = 0;
let listeners: Array<(entries: TxEntry[]) => void> = [];
let currentEntries: TxEntry[] = [];

function notify() {
  listeners.forEach((l) => l([...currentEntries]));
}

export function pushTxEntry(entry: Omit<TxEntry, "id" | "timestamp">) {
  currentEntries = [
    { ...entry, id: nextId++, timestamp: Date.now() },
    ...currentEntries,
  ].slice(0, MAX_ENTRIES);
  notify();
}

export function useTxFeed() {
  const [entries, setEntries] = useState<TxEntry[]>([]);

  useEffect(() => {
    listeners.push(setEntries);
    setEntries([...currentEntries]);
    return () => {
      listeners = listeners.filter((l) => l !== setEntries);
    };
  }, []);

  return entries;
}
