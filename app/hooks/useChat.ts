"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Peer, { DataConnection } from "peerjs";

export interface ChatMessage {
  sender: string;
  color: string;
  message: string;
}

// Generate a deterministic peer ID from match + wallet
function makePeerId(matchId: number, walletAddress: string): string {
  // PeerJS IDs can't have special chars, use a simple hash
  const raw = `wru-${matchId}-${walletAddress.slice(0, 16)}`;
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}

export function useChat(
  matchId: number | null,
  playerName: string,
  playerColor: string,
  localWallet: string,
  allPlayerWallets: string[]
) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const peerRef = useRef<Peer | null>(null);
  const connectionsRef = useRef<Map<string, DataConnection>>(new Map());
  const connectedPeersRef = useRef<Set<string>>(new Set());

  // Broadcast to all connected peers
  const broadcast = useCallback((data: any) => {
    for (const conn of connectionsRef.current.values()) {
      if (conn.open) {
        conn.send(data);
      }
    }
  }, []);

  const handleIncoming = useCallback((data: any) => {
    if (data.type === "chat") {
      setMessages((prev) => [...prev, data].slice(-30));
    }
  }, []);

  const setupConnection = useCallback(
    (conn: DataConnection) => {
      const peerId = conn.peer;
      if (connectedPeersRef.current.has(peerId)) {
        return;
      }
      connectedPeersRef.current.add(peerId);
      connectionsRef.current.set(peerId, conn);

      conn.on("data", (data: any) => handleIncoming(data));
      conn.on("close", () => {
        connectionsRef.current.delete(peerId);
        connectedPeersRef.current.delete(peerId);
      });
      conn.on("error", () => {
        connectionsRef.current.delete(peerId);
        connectedPeersRef.current.delete(peerId);
      });
    },
    [handleIncoming]
  );

  // Initialize peer and connect to other players
  useEffect(() => {
    if (matchId === null || !localWallet || allPlayerWallets.length === 0) return;

    const myPeerId = makePeerId(matchId, localWallet);

    const peer = new Peer(myPeerId);
    peerRef.current = peer;

    peer.on("open", () => {
      // Connect to all other players
      for (const wallet of allPlayerWallets) {
        if (wallet === localWallet) continue;
        const targetPeerId = makePeerId(matchId, wallet);
        if (connectedPeersRef.current.has(targetPeerId)) continue;

        const conn = peer.connect(targetPeerId, { reliable: true });
        conn.on("open", () => setupConnection(conn));
      }
    });

    // Accept incoming connections
    peer.on("connection", (conn) => {
      conn.on("open", () => setupConnection(conn));
    });

    peer.on("error", (err) => {
      // Peer not found is expected if other player hasn't joined yet
      if (err.type !== "peer-unavailable") {
        console.warn("PeerJS error:", err.type);
      }
    });

    // Retry connecting to peers that weren't available yet
    const retryInterval = setInterval(() => {
      if (!peerRef.current || peerRef.current.destroyed) return;
      for (const wallet of allPlayerWallets) {
        if (wallet === localWallet) continue;
        const targetPeerId = makePeerId(matchId, wallet);
        if (connectedPeersRef.current.has(targetPeerId)) continue;

        const conn = peerRef.current.connect(targetPeerId, { reliable: true });
        conn.on("open", () => setupConnection(conn));
      }
    }, 3000);

    return () => {
      clearInterval(retryInterval);
      peer.destroy();
      peerRef.current = null;
      connectionsRef.current.clear();
      connectedPeersRef.current.clear();
    };
  }, [matchId, localWallet, allPlayerWallets.join(","), setupConnection]);

  const sendMessage = useCallback(
    (message: string) => {
      const msg = {
        type: "chat" as const,
        sender: playerName,
        color: playerColor,
        message,
      };
      // Add to own messages
      setMessages((prev) => [...prev, msg].slice(-30));
      // Broadcast to peers
      broadcast(msg);
    },
    [playerName, playerColor, broadcast]
  );

  return { messages, sendMessage };
}
