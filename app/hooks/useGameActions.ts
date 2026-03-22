"use client";

import { useCallback, useRef } from "react";
import {
  Keypair,
  Transaction,
  TransactionInstruction,
  PublicKey,
  Connection,
} from "@solana/web3.js";
import { Program, AnchorProvider, type Idl } from "@coral-xyz/anchor";
import { useGameWallet } from "@/contexts/GameWalletContext";
import { useSolanaConnection } from "@/contexts/SolanaConnectionContext";
import { SOLANA_CONFIG } from "@/services/solana/config";
import { findGameMatchPda, findMatchQueuePda, findPlayerProfilePda } from "@/services/solana/pda";
import idlJson from "@/services/solana/idl.json";

// Blockhash cache to reduce latency
let cachedBlockhash: { hash: string; timestamp: number } | null = null;
const BLOCKHASH_TTL = 5_000;

async function getCachedBlockhash(connection: Connection): Promise<string> {
  if (
    cachedBlockhash &&
    Date.now() - cachedBlockhash.timestamp < BLOCKHASH_TTL
  ) {
    return cachedBlockhash.hash;
  }
  const { blockhash } = await connection.getLatestBlockhash();
  cachedBlockhash = { hash: blockhash, timestamp: Date.now() };
  return blockhash;
}

async function sendSessionTx(
  connection: Connection,
  ix: any,
  sessionSigner: Keypair
) {
  // Use fresh blockhash each time to avoid "already processed" errors
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = new Transaction().add(ix);
  tx.recentBlockhash = blockhash;
  tx.feePayer = sessionSigner.publicKey;
  tx.sign(sessionSigner);
  try {
    await connection.sendRawTransaction(tx.serialize(), {
      skipPreflight: true,
    });
  } catch (e) {
    // Silently ignore ER tx failures (fire-and-forget)
  }
}

export function useGameActions(
  matchId: number | null,
  sessionSigner: Keypair | null
) {
  const { publicKey, sendTransaction } = useGameWallet();
  const { baseConnection, erConnection } = useSolanaConnection();
  const programRef = useRef<Program | null>(null);

  // Lazy init program
  const getProgram = useCallback(() => {
    if (!programRef.current) {
      const provider = new AnchorProvider(
        baseConnection,
        {
          publicKey: publicKey || PublicKey.default,
          signTransaction: async (tx: any) => tx,
          signAllTransactions: async (txs: any) => txs,
        } as any,
        { commitment: "processed" }
      );
      programRef.current = new Program(idlJson as Idl, provider);
    }
    return programRef.current;
  }, [baseConnection, publicKey]);

  // --- Profile ---

  const fetchProfile = useCallback(async () => {
    if (!publicKey) return null;
    const program = getProgram();
    const [profilePda] = findPlayerProfilePda(publicKey);
    try {
      return await (program.account as any).playerProfile.fetch(profilePda);
    } catch {
      return null;
    }
  }, [publicKey, getProgram]);

  const buildCreateProfileIx = useCallback(async (name: string, sessionSignerPubkey: PublicKey) => {
    if (!publicKey) return null;
    const program = getProgram();
    const [profilePda] = findPlayerProfilePda(publicKey);

    return program.methods
      .createProfile(name, sessionSignerPubkey)
      .accounts({
        player: publicKey,
        playerProfile: profilePda,
      })
      .instruction();
  }, [publicKey, getProgram]);

  // --- Fetch helpers ---

  const fetchQueue = useCallback(async () => {
    const program = getProgram();
    const [queuePda] = findMatchQueuePda();
    try {
      return await (program.account as any).matchQueue.fetch(queuePda);
    } catch {
      return null;
    }
  }, [getProgram]);

  const fetchMatch = useCallback(async (targetMatchId: number) => {
    const program = getProgram();
    const [matchPda] = findGameMatchPda(targetMatchId);
    try {
      return await (program.account as any).gameMatch.fetch(matchPda);
    } catch {
      return null;
    }
  }, [getProgram]);

  // --- Base layer actions (wallet signs) ---

  const initializeQueue = useCallback(async () => {
    if (!publicKey) return;
    const program = getProgram();
    const [queuePda] = findMatchQueuePda();
    const ix = await program.methods
      .initializeQueue()
      .accounts({ payer: publicKey, matchQueue: queuePda })
      .instruction();
    const tx = new Transaction().add(ix);
    await sendTransaction(tx, baseConnection, { skipPreflight: true });
  }, [publicKey, sendTransaction, baseConnection, getProgram]);

  const ensureQueueInitialized = useCallback(async () => {
    if (!publicKey) return;
    const program = getProgram();
    const [queuePda] = findMatchQueuePda();
    try {
      await (program.account as any).matchQueue.fetch(queuePda);
      // Already initialized
    } catch {
      console.log("Initializing MatchQueue...");
      const ix = await program.methods
        .initializeQueue()
        .accounts({ payer: publicKey, matchQueue: queuePda })
        .instruction();
      const tx = new Transaction().add(ix);
      const sig = await sendTransaction(tx, baseConnection, { skipPreflight: true });
      await baseConnection.confirmTransaction(sig, "confirmed");
      console.log("MatchQueue initialized");
    }
  }, [publicKey, sendTransaction, baseConnection, getProgram]);

  const joinQueue = useCallback(async (): Promise<number | null> => {
    if (!publicKey) return null;
    const program = getProgram();
    const [queuePda] = findMatchQueuePda();
    const [profilePda] = findPlayerProfilePda(publicKey);

    // Ensure queue exists first
    await ensureQueueInitialized();

    const queue = await (program.account as any).matchQueue.fetch(queuePda);
    const currentId = Number(queue.currentMatchId);

    // Try to join existing open match
    if (currentId > 0) {
      const [matchPda] = findGameMatchPda(currentId);
      try {
        const match = await (program.account as any).gameMatch.fetch(matchPda);
        const phase = Object.keys(match.phase)[0];
        const playerCount = match.playerCount;
        const alreadyJoined = match.players.some(
          (p: any) => p.wallet.toBase58() === publicKey.toBase58()
        );

        if (phase === "lobby" && playerCount < 5 && !alreadyJoined) {
          // Join existing match
          const joinIx = await program.methods
            .joinMatch()
            .accounts({
              player: publicKey,
              playerProfile: profilePda,
              gameMatch: matchPda,
            })
            .instruction();

          const tx = new Transaction().add(joinIx);
          const sig = await sendTransaction(tx, baseConnection, { skipPreflight: true });
          await baseConnection.confirmTransaction(sig, "confirmed");
          return currentId;
        }
      } catch {
        // Match doesn't exist or is invalid, create new
      }
    }

    // No open match — create new + join
    const nextId = Number(queue.nextMatchId);
    const [matchPda] = findGameMatchPda(nextId);

    const createIx = await program.methods
      .createMatch()
      .accounts({
        host: publicKey,
        matchQueue: queuePda,
        gameMatch: matchPda,
      })
      .instruction();

    const joinIx = await program.methods
      .joinMatch()
      .accounts({
        player: publicKey,
        playerProfile: profilePda,
        gameMatch: matchPda,
      })
      .instruction();

    const tx = new Transaction().add(createIx, joinIx);
    const sig = await sendTransaction(tx, baseConnection, { skipPreflight: true });
    await baseConnection.confirmTransaction(sig, "confirmed");
    return nextId;
  }, [publicKey, sendTransaction, baseConnection, getProgram, ensureQueueInitialized]);

  const delegateMatch = useCallback(
    async (targetMatchId: number) => {
      if (!publicKey) return;
      const program = getProgram();
      const [matchPda] = findGameMatchPda(targetMatchId);

      const validator = SOLANA_CONFIG.magic.localValidator;
      const ix = await program.methods
        .delegateMatch(validator)
        .accounts({ host: publicKey, gameMatch: matchPda })
        .instruction();

      const tx = new Transaction().add(ix);
      const sig = await sendTransaction(tx, baseConnection, { skipPreflight: true });
      await baseConnection.confirmTransaction(sig, "confirmed");
    },
    [publicKey, sendTransaction, baseConnection, getProgram]
  );

  // --- Base layer VRF ---

  const requestStartVrfBaseLayer = useCallback(
    async (targetMatchId: number) => {
      if (!publicKey) return;
      const program = getProgram();
      const [matchPda] = findGameMatchPda(targetMatchId);

      const ix = await program.methods
        .requestStartVrf()
        .accounts({
          payer: publicKey,
          gameMatch: matchPda,
          oracleQueue: SOLANA_CONFIG.vrfOracleQueue,
        })
        .instruction();

      const tx = new Transaction().add(ix);
      const sig = await sendTransaction(tx, baseConnection, { skipPreflight: true });
      await baseConnection.confirmTransaction(sig, "confirmed");
    },
    [publicKey, sendTransaction, baseConnection, getProgram]
  );

  const waitForGameReady = useCallback(
    async (targetMatchId: number, timeoutMs: number = 30000) => {
      const [matchPda] = findGameMatchPda(targetMatchId);
      const program = getProgram();

      return new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          baseConnection.removeAccountChangeListener(subId);
          reject(new Error("Timed out waiting for game to be ready"));
        }, timeoutMs);

        const subId = baseConnection.onAccountChange(
          matchPda,
          (accountInfo) => {
            try {
              const decoded = (program as any).coder.accounts.decode("gameMatch", accountInfo.data);
              const phase = Object.keys(decoded.phase)[0];
              const vrfStatus = Object.keys(decoded.vrfStatus)[0];
              console.log("Account changed - phase:", phase, "vrf:", vrfStatus);

              if (phase === "playing" && vrfStatus === "fulfilled") {
                clearTimeout(timeout);
                baseConnection.removeAccountChangeListener(subId);
                resolve();
              }
            } catch {}
          },
          "confirmed"
        );

        // Also check immediately in case it's already ready
        (program.account as any).gameMatch.fetch(matchPda).then((data: any) => {
          const phase = Object.keys(data.phase)[0];
          const vrfStatus = Object.keys(data.vrfStatus)[0];
          if (phase === "playing" && vrfStatus === "fulfilled") {
            clearTimeout(timeout);
            baseConnection.removeAccountChangeListener(subId);
            resolve();
          }
        }).catch(() => {});
      });
    },
    [getProgram, baseConnection]
  );

  // --- ER actions (session signer signs) ---

  const requestStartVrf = useCallback(async () => {
    if (!sessionSigner || matchId === null) return;
    const program = getProgram();
    const [matchPda] = findGameMatchPda(matchId);

    const ix = await program.methods
      .requestStartVrf()
      .accounts({
        payer: sessionSigner.publicKey,
        gameMatch: matchPda,
        oracleQueue: SOLANA_CONFIG.vrfOracleQueue,
      })
      .instruction();

    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, erConnection, getProgram]);

  const movePlayer = useCallback(
    async (x: number, z: number) => {
      if (!sessionSigner || matchId === null) return;
      const program = getProgram();
      const [matchPda] = findGameMatchPda(matchId);

      const ix = await program.methods
        .movePlayer(Math.round(x * 10), Math.round(z * 10))
        .accounts({
          gameMatch: matchPda,
          sessionSigner: sessionSigner.publicKey,
        })
        .instruction();

      await sendSessionTx(erConnection, ix, sessionSigner);
    },
    [sessionSigner, matchId, erConnection, getProgram]
  );


  const startTask = useCallback(
    async (taskIndex: number) => {
      if (!sessionSigner || matchId === null) return;
      const program = getProgram();
      const [matchPda] = findGameMatchPda(matchId);

      const ix = await program.methods
        .startTask(taskIndex)
        .accounts({
          gameMatch: matchPda,
          sessionSigner: sessionSigner.publicKey,
        })
        .instruction();

      await sendSessionTx(erConnection, ix, sessionSigner);
    },
    [sessionSigner, matchId, erConnection, getProgram]
  );

  const completeTask = useCallback(
    async (taskIndex: number) => {
      if (!sessionSigner || matchId === null) return;
      const program = getProgram();
      const [matchPda] = findGameMatchPda(matchId);

      const ix = await program.methods
        .completeTask(taskIndex)
        .accounts({
          gameMatch: matchPda,
          sessionSigner: sessionSigner.publicKey,
        })
        .instruction();

      await sendSessionTx(erConnection, ix, sessionSigner);
    },
    [sessionSigner, matchId, erConnection, getProgram]
  );

  const rugPull = useCallback(
    async (targetIndex: number) => {
      if (!sessionSigner || matchId === null) return;
      const program = getProgram();
      const [matchPda] = findGameMatchPda(matchId);

      const ix = await program.methods
        .rugPull(targetIndex)
        .accounts({
          gameMatch: matchPda,
          sessionSigner: sessionSigner.publicKey,
        })
        .instruction();

      await sendSessionTx(erConnection, ix, sessionSigner);
    },
    [sessionSigner, matchId, erConnection, getProgram]
  );

  const reportBody = useCallback(
    async (bodyIndex: number) => {
      if (!sessionSigner || matchId === null) return;
      const program = getProgram();
      const [matchPda] = findGameMatchPda(matchId);

      const ix = await program.methods
        .reportBody(bodyIndex)
        .accounts({
          gameMatch: matchPda,
          sessionSigner: sessionSigner.publicKey,
        })
        .instruction();

      await sendSessionTx(erConnection, ix, sessionSigner);
    },
    [sessionSigner, matchId, erConnection, getProgram]
  );

  const callEmergency = useCallback(async () => {
    if (!sessionSigner || matchId === null) return;
    const program = getProgram();
    const [matchPda] = findGameMatchPda(matchId);

    const ix = await program.methods
      .callEmergency()
      .accounts({
        gameMatch: matchPda,
        sessionSigner: sessionSigner.publicKey,
      })
      .instruction();

    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, erConnection, getProgram]);

  const castVote = useCallback(
    async (target: number) => {
      if (!sessionSigner || matchId === null) return;
      const program = getProgram();
      const [matchPda] = findGameMatchPda(matchId);

      const ix = await program.methods
        .castVote(target)
        .accounts({
          gameMatch: matchPda,
          sessionSigner: sessionSigner.publicKey,
        })
        .instruction();

      await sendSessionTx(erConnection, ix, sessionSigner);
    },
    [sessionSigner, matchId, erConnection, getProgram]
  );

  const endVoting = useCallback(async () => {
    if (!sessionSigner || matchId === null) return;
    const program = getProgram();
    const [matchPda] = findGameMatchPda(matchId);

    const ix = await program.methods
      .endVoting()
      .accounts({ gameMatch: matchPda })
      .instruction();

    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, erConnection, getProgram]);

  return {
    fetchProfile,
    buildCreateProfileIx,
    fetchQueue,
    fetchMatch,
    initializeQueue,
    joinQueue,
    delegateMatch,
    requestStartVrfBaseLayer,
    waitForGameReady,
    requestStartVrf,
    movePlayer,
    startTask,
    completeTask,
    rugPull,
    reportBody,
    callEmergency,
    castVote,
    endVoting,
  };
}
