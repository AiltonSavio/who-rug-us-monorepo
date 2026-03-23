"use client";

import { useCallback, useRef } from "react";
import { Keypair, Transaction, PublicKey, Connection, SystemProgram } from "@solana/web3.js";
import { BN, Program, AnchorProvider, type Idl } from "@coral-xyz/anchor";
import { useGameWallet } from "@/contexts/GameWalletContext";
import { useSolanaConnection } from "@/contexts/SolanaConnectionContext";
import { SOLANA_CONFIG } from "@/services/solana/config";
import {
  findGameMatchPda, findMatchQueuePda, findPlayerProfilePda, findPlayerSecretPda,
  findGroupPda, findPermissionPda,
} from "@/services/solana/pda";
import idlJson from "@/services/solana/idl.json";

import { pushTxEntry } from "./useTxFeed";

const isPer = !SOLANA_CONFIG.isLocal;

// Track ping: rolling average of last 5 txs
let lastPingMs: number | null = null;
const pingHistory: number[] = [];
const PING_HISTORY_SIZE = 5;
const PING_THRESHOLD = 300; // ms — above this, start scaling speed down

export function getLastPing() { return lastPingMs; }

export function getAvgPing(): number | null {
  if (pingHistory.length === 0) return null;
  return pingHistory.reduce((a, b) => a + b, 0) / pingHistory.length;
}

/** Returns a speed multiplier: 1.0 at ≤300ms, scales down linearly to 0.3 at 1000ms+ */
export function getSpeedScale(): number {
  const avg = getAvgPing();
  if (avg === null || avg <= PING_THRESHOLD) return 1.0;
  // Linear scale: 300ms→1.0, 1000ms→0.3
  const scale = 1.0 - 0.7 * Math.min((avg - PING_THRESHOLD) / 700, 1.0);
  return Math.max(scale, 0.3);
}

function recordPing(ms: number) {
  lastPingMs = ms;
  pingHistory.push(ms);
  if (pingHistory.length > PING_HISTORY_SIZE) pingHistory.shift();
}

// Tx context: set by caller before sendSessionTx
let txPlayerColor = "#FFFFFF";
let txPlayerName = "?";
export function setTxContext(color: string, name: string) {
  txPlayerColor = color;
  txPlayerName = name;
}

async function sendSessionTx(connection: Connection, ix: any, sessionSigner: Keypair) {
  try {
    const start = performance.now();
    const tx = new Transaction().add(ix);
    const { blockhash } = await connection.getLatestBlockhash();
    tx.recentBlockhash = blockhash; tx.feePayer = sessionSigner.publicKey; tx.sign(sessionSigner);
    const sim = await connection.simulateTransaction(tx);
    if (sim.value.err) {
      console.error("[ER fail]", JSON.stringify(sim.value.err), sim.value.logs?.slice(-3));
    }
    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });

    const pingMs = Math.round(performance.now() - start);
    recordPing(pingMs);
    pushTxEntry({
      sig,
      playerColor: txPlayerColor,
      playerName: txPlayerName,
      type: "out",
      pingMs,
    });
  } catch {
    // Fire-and-forget
  }
}

export function useGameActions(matchId: number | null, sessionSigner: Keypair | null) {
  const { publicKey, sendTransaction, signAllTransactions } = useGameWallet();
  const { baseConnection, erConnection } = useSolanaConnection();
  const programRef = useRef<Program | null>(null);

  const getProgram = useCallback(() => {
    if (!programRef.current) {
      const provider = new AnchorProvider(baseConnection,
        { publicKey: publicKey || PublicKey.default, signTransaction: async (tx: any) => tx, signAllTransactions: async (txs: any) => txs } as any,
        { commitment: "processed" });
      programRef.current = new Program(idlJson as Idl, provider);
    }
    return programRef.current;
  }, [baseConnection, publicKey]);

  const getPlayerWallets = useCallback(async (): Promise<PublicKey[]> => {
    if (matchId === null) return [];
    const program = getProgram();
    const [matchPda] = findGameMatchPda(matchId);
    try { const d = await (program.account as any).gameMatch.fetch(matchPda); return d.players.map((p: any) => p.wallet as PublicKey); }
    catch { return []; }
  }, [matchId, getProgram]);

  // --- Profile ---

  const fetchProfile = useCallback(async () => {
    if (!publicKey) return null;
    const [pda] = findPlayerProfilePda(publicKey);
    try { return await (getProgram().account as any).playerProfile.fetch(pda); } catch { return null; }
  }, [publicKey, getProgram]);

  const buildCreateProfileIx = useCallback(async (name: string, sessionSignerPubkey: PublicKey) => {
    if (!publicKey) return null;
    const [pda] = findPlayerProfilePda(publicKey);
    return getProgram().methods.createProfile(name, sessionSignerPubkey).accounts({ player: publicKey, playerProfile: pda }).instruction();
  }, [publicKey, getProgram]);

  const buildUpdateProfileIx = useCallback(async (name: string | undefined, sessionSignerPubkey: PublicKey | undefined) => {
    if (!publicKey) return null;
    const [pda] = findPlayerProfilePda(publicKey);
    return getProgram().methods.updateProfile(name ?? null, sessionSignerPubkey ?? null).accounts({ player: publicKey, playerProfile: pda }).instruction();
  }, [publicKey, getProgram]);

  // --- Queue ---

  const fetchQueue = useCallback(async () => {
    const [pda] = findMatchQueuePda();
    try { return await (getProgram().account as any).matchQueue.fetch(pda); } catch { return null; }
  }, [getProgram]);

  const fetchMatch = useCallback(async (mid: number) => {
    const [pda] = findGameMatchPda(mid);
    try { return await (getProgram().account as any).gameMatch.fetch(pda); } catch { return null; }
  }, [getProgram]);

  const initializeQueue = useCallback(async () => {
    if (!publicKey) return;
    const [pda] = findMatchQueuePda();
    const ix = await getProgram().methods.initializeQueue().accounts({ payer: publicKey, matchQueue: pda }).instruction();
    await sendTransaction(new Transaction().add(ix), baseConnection, { skipPreflight: true });
  }, [publicKey, sendTransaction, baseConnection, getProgram]);

  const ensureQueueInitialized = useCallback(async () => {
    if (!publicKey) return;
    const [pda] = findMatchQueuePda();
    try { await (getProgram().account as any).matchQueue.fetch(pda); }
    catch {
      const ix = await getProgram().methods.initializeQueue().accounts({ payer: publicKey, matchQueue: pda }).instruction();
      const sig = await sendTransaction(new Transaction().add(ix), baseConnection, { skipPreflight: true });
      await baseConnection.confirmTransaction(sig, "confirmed");
    }
  }, [publicKey, sendTransaction, baseConnection, getProgram]);

  const joinQueue = useCallback(async (): Promise<number | null> => {
    if (!publicKey) return null;
    const program = getProgram();
    const [queuePda] = findMatchQueuePda();
    const [profilePda] = findPlayerProfilePda(publicKey);
    await ensureQueueInitialized();

    const queue = await (program.account as any).matchQueue.fetch(queuePda);
    const currentId = Number(queue.currentMatchId);

    if (currentId > 0) {
      const [matchPda] = findGameMatchPda(currentId);
      try {
        const info = await baseConnection.getAccountInfo(matchPda);
        const isDelegated = info?.owner.toBase58() === "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh";
        if (!isDelegated && info) {
          const match = await (program.account as any).gameMatch.fetch(matchPda);
          const phase = Object.keys(match.phase)[0];
          const alreadyJoined = match.players.some((p: any) => p.wallet.toBase58() === publicKey.toBase58());
          if (alreadyJoined && phase === "lobby") return currentId;
          if (phase === "lobby" && match.playerCount < 5 && !alreadyJoined) {
            const ix = await program.methods.joinMatch().accounts({ player: publicKey, playerProfile: profilePda, gameMatch: matchPda }).instruction();
            const sig = await sendTransaction(new Transaction().add(ix), baseConnection, { skipPreflight: true });
            await baseConnection.confirmTransaction(sig, "confirmed");
            return currentId;
          }
        }
      } catch {}
    }

    const nextId = Number(queue.nextMatchId);
    const [matchPda] = findGameMatchPda(nextId);
    const createIx = await program.methods.createMatch().accounts({ host: publicKey, matchQueue: queuePda, gameMatch: matchPda }).instruction();
    const joinIx = await program.methods.joinMatch().accounts({ player: publicKey, playerProfile: profilePda, gameMatch: matchPda }).instruction();
    const sig = await sendTransaction(new Transaction().add(createIx, joinIx), baseConnection, { skipPreflight: true });
    await baseConnection.confirmTransaction(sig, "confirmed");
    return nextId;
  }, [publicKey, sendTransaction, baseConnection, getProgram, ensureQueueInitialized]);

  // --- Delegation ---

  const MIN_SESSION_BALANCE = 50_000_000;  // 0.05 SOL — threshold to trigger top-up
  const SESSION_TOP_UP = 300_000_000;      // 0.3 SOL — covers secrets + permissions + delegation rent

  /** Ensure session key has enough SOL, top up from wallet if needed (1 wallet prompt) */
  const ensureSessionFunded = useCallback(async () => {
    if (!publicKey || !sessionSigner) return;
    const balance = await baseConnection.getBalance(sessionSigner.publicKey);
    if (balance >= MIN_SESSION_BALANCE) return;

    console.log(`Session key low (${(balance / 1e9).toFixed(4)} SOL), topping up to 0.2 SOL...`);
    const topUp = SystemProgram.transfer({
      fromPubkey: publicKey,
      toPubkey: sessionSigner.publicKey,
      lamports: SESSION_TOP_UP - balance,
    });
    const sig = await sendTransaction(new Transaction().add(topUp), baseConnection, { skipPreflight: true });
    await baseConnection.confirmTransaction(sig, "confirmed");
  }, [publicKey, sessionSigner, sendTransaction, baseConnection]);

  const delegateMatch = useCallback(async (targetMatchId: number) => {
    if (!sessionSigner) return;
    await ensureSessionFunded();
    const [matchPda] = findGameMatchPda(targetMatchId);
    const validator = SOLANA_CONFIG.magic.validator;
    const ix = await getProgram().methods.delegateMatch(validator).accounts({ payer: sessionSigner.publicKey, gameMatch: matchPda }).instruction();
    const { blockhash, lastValidBlockHeight } = await baseConnection.getLatestBlockhash();
    const tx = new Transaction().add(ix);
    tx.recentBlockhash = blockhash; tx.feePayer = sessionSigner.publicKey; tx.sign(sessionSigner);
    const sig = await baseConnection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    await baseConnection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  }, [sessionSigner, baseConnection, getProgram, ensureSessionFunded]);

  const sendSessionBaseTx = useCallback(async (...ixs: any[]) => {
    if (!sessionSigner) throw new Error("No session signer");
    const payer = sessionSigner.publicKey;
    const MAX_RETRIES = 3;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const { blockhash, lastValidBlockHeight } = await baseConnection.getLatestBlockhash();
        const tx = new Transaction();
        ixs.forEach(ix => tx.add(ix));
        tx.recentBlockhash = blockhash; tx.feePayer = payer; tx.sign(sessionSigner);
        const sig = await baseConnection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
        await baseConnection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
        return;
      } catch (e: any) {
        if (attempt < MAX_RETRIES - 1 && (e?.message?.includes("expired") || e?.message?.includes("Blockhei"))) {
          console.log(`Base tx expired, retrying (${attempt + 2}/${MAX_RETRIES})...`);
          continue;
        }
        throw e;
      }
    }
  }, [sessionSigner, baseConnection]);

  /** PER: Create PlayerSecret accounts on base layer */
  const initPrivateAccounts = useCallback(async (targetMatchId: number) => {
    if (!sessionSigner || !isPer) return;
    await ensureSessionFunded();
    const program = getProgram();
    const [matchPda] = findGameMatchPda(targetMatchId);
    const wallets = await getPlayerWallets();
    if (wallets.length < 5) throw new Error("Game not full");
    const secretPdas = wallets.map((w) => findPlayerSecretPda(targetMatchId, w)[0]);
    const payer = sessionSigner.publicKey;

    console.log("Initializing player secrets...");
    await sendSessionBaseTx(await program.methods.initPlayerSecrets()
      .accounts({ payer, gameMatch: matchPda, playerSecret0: secretPdas[0], playerSecret1: secretPdas[1], playerSecret2: secretPdas[2], playerSecret3: secretPdas[3], playerSecret4: secretPdas[4] }).instruction());

    // Create Permission Group + Permission for each PlayerSecret (TEE read access)
    console.log("Creating PER permissions...");
    for (let i = 0; i < wallets.length; i++) {
      const [groupPda] = findGroupPda(secretPdas[i]);
      const [permissionPda] = findPermissionPda(secretPdas[i]);
      await sendSessionBaseTx(await program.methods.createPlayerPermission()
        .accounts({
          payer,
          playerSecret: secretPdas[i],
          group: groupPda,
          permission: permissionPda,
          permissionProgram: SOLANA_CONFIG.permissionProgram,
        }).instruction());
    }

    // Mark this tab as the one that paid for setup
    sessionStorage.setItem("who-rug-us-paid-match", String(targetMatchId));
  }, [sessionSigner, getProgram, getPlayerWallets, ensureSessionFunded, sendSessionBaseTx]);

  /** PER: Delegate match (regular ER) + secrets (TEE) after VRF fulfilled */
  const delegateAndStartGame = useCallback(async (targetMatchId: number) => {
    if (!sessionSigner || !isPer) return;
    const program = getProgram();
    const [matchPda] = findGameMatchPda(targetMatchId);
    const erValidator = SOLANA_CONFIG.magic.validator;      // regular ER for public GameMatch
    const teeValidator = SOLANA_CONFIG.magic.teeValidator;  // TEE for private PlayerSecrets
    const wallets = await getPlayerWallets();
    const payer = sessionSigner.publicKey;

    // Delegate all accounts to the same ER validator
    // (TEE is used for authenticated READS via auth token, not for writes)
    console.log("Delegating match to ER...");
    await sendSessionBaseTx(await program.methods.delegateMatch(erValidator).accounts({ payer, gameMatch: matchPda }).instruction());

    // Delegate PlayerSecrets to same ER (instructions need both GameMatch + Secrets on same validator)
    const secretValidator = erValidator;
    const delegateIxs: any[] = [];
    for (const w of wallets) {
      const [pda] = findPlayerSecretPda(targetMatchId, w);
      delegateIxs.push(await program.methods.delegatePlayerSecret(new BN(targetMatchId), w, secretValidator)
        .accounts({ payer, playerSecret: pda }).instruction());
    }
    for (let i = 0; i < delegateIxs.length; i += 4) {
      console.log(`Delegating secrets to TEE batch ${Math.floor(i/4) + 1}...`);
      await sendSessionBaseTx(...delegateIxs.slice(i, i + 4));
    }

    // Wait for ER to pick up delegated accounts (poll until readable)
    console.log("Waiting for ER to pick up accounts...");
    const [matchPdaCheck] = findGameMatchPda(targetMatchId);
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const info = await erConnection.getAccountInfo(matchPdaCheck);
        if (info && info.data.length > 0) {
          console.log("ER has the accounts!");
          break;
        }
      } catch {}
    }
  }, [sessionSigner, getProgram, getPlayerWallets, sendSessionBaseTx, erConnection]);

  // --- VRF ---

  const requestStartVrfBaseLayer = useCallback(async (targetMatchId: number) => {
    if (!sessionSigner) return;
    await ensureSessionFunded();
    const program = getProgram();
    const [matchPda] = findGameMatchPda(targetMatchId);
    const payer = sessionSigner.publicKey;
    const accounts: any = { payer, gameMatch: matchPda, oracleQueue: SOLANA_CONFIG.vrfOracleQueue };
    if (isPer) {
      const wallets = await getPlayerWallets();
      const secretPdas = wallets.map((w) => findPlayerSecretPda(targetMatchId, w)[0]);
      Object.assign(accounts, { playerSecret0: secretPdas[0], playerSecret1: secretPdas[1], playerSecret2: secretPdas[2], playerSecret3: secretPdas[3], playerSecret4: secretPdas[4] });
    }
    const ix = await program.methods.requestStartVrf().accounts(accounts).instruction();
    const { blockhash, lastValidBlockHeight } = await baseConnection.getLatestBlockhash();
    const tx = new Transaction().add(ix);
    tx.recentBlockhash = blockhash; tx.feePayer = payer; tx.sign(sessionSigner);
    const sig = await baseConnection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    await baseConnection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  }, [sessionSigner, baseConnection, getProgram, getPlayerWallets, ensureSessionFunded]);

  const waitForGameReady = useCallback(async (targetMatchId: number, timeoutMs: number = 30000) => {
    const [matchPda] = findGameMatchPda(targetMatchId);
    const program = getProgram();
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => { baseConnection.removeAccountChangeListener(subId); reject(new Error("Timeout")); }, timeoutMs);
      const subId = baseConnection.onAccountChange(matchPda, (info) => {
        try {
          const d = (program as any).coder.accounts.decode("gameMatch", info.data);
          if (Object.keys(d.phase)[0] === "playing" && Object.keys(d.vrfStatus)[0] === "fulfilled") {
            clearTimeout(timeout); baseConnection.removeAccountChangeListener(subId); resolve();
          }
        } catch {}
      }, "confirmed");
      (program.account as any).gameMatch.fetch(matchPda).then((d: any) => {
        if (Object.keys(d.phase)[0] === "playing" && Object.keys(d.vrfStatus)[0] === "fulfilled") {
          clearTimeout(timeout); baseConnection.removeAccountChangeListener(subId); resolve();
        }
      }).catch(() => {});
    });
  }, [getProgram, baseConnection]);

  const requestStartVrf = useCallback(async () => {
    if (!sessionSigner || matchId === null) return;
    const program = getProgram();
    const [matchPda] = findGameMatchPda(matchId);
    const accounts: any = { payer: sessionSigner.publicKey, gameMatch: matchPda, oracleQueue: SOLANA_CONFIG.vrfOracleQueue };
    if (isPer) {
      const wallets = await getPlayerWallets();
      const secretPdas = wallets.map((w) => findPlayerSecretPda(matchId, w)[0]);
      Object.assign(accounts, { playerSecret0: secretPdas[0], playerSecret1: secretPdas[1], playerSecret2: secretPdas[2], playerSecret3: secretPdas[3], playerSecret4: secretPdas[4] });
    }
    const ix = await program.methods.requestStartVrf().accounts(accounts).instruction();
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, erConnection, getProgram, getPlayerWallets]);

  // --- Gameplay (all use GameAction: gameMatch + sessionSigner) ---

  const movePlayer = useCallback(async (x: number, z: number) => {
    if (!sessionSigner || matchId === null) return;
    const [matchPda] = findGameMatchPda(matchId);
    const ix = await getProgram().methods.movePlayer(Math.round(x * 10), Math.round(z * 10))
      .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey }).instruction();
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, erConnection, getProgram]);

  const startTask = useCallback(async (taskIndex: number) => {
    if (!sessionSigner || matchId === null || !publicKey) return;
    const [matchPda] = findGameMatchPda(matchId);
    let ix;
    if (isPer) {
      const [secretPda] = findPlayerSecretPda(matchId, publicKey);
      ix = await getProgram().methods.startTask(taskIndex)
        .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey, playerSecret: secretPda }).instruction();
    } else {
      ix = await getProgram().methods.startTask(taskIndex)
        .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey }).instruction();
    }
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, publicKey, erConnection, getProgram]);

  const completeTask = useCallback(async (taskIndex: number) => {
    if (!sessionSigner || matchId === null || !publicKey) return;
    const [matchPda] = findGameMatchPda(matchId);
    let ix;
    if (isPer) {
      const [secretPda] = findPlayerSecretPda(matchId, publicKey);
      ix = await getProgram().methods.completeTask(taskIndex)
        .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey, playerSecret: secretPda }).instruction();
    } else {
      ix = await getProgram().methods.completeTask(taskIndex)
        .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey }).instruction();
    }
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, publicKey, erConnection, getProgram]);

  const rugPull = useCallback(async (targetIndex: number, targetWallet?: PublicKey) => {
    if (!sessionSigner || matchId === null || !publicKey) return;
    const [matchPda] = findGameMatchPda(matchId);
    let ix;
    if (isPer && targetWallet) {
      const [attackerPda] = findPlayerSecretPda(matchId, publicKey);
      const [targetPda] = findPlayerSecretPda(matchId, targetWallet);
      ix = await getProgram().methods.rugPull(targetIndex)
        .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey, attackerSecret: attackerPda, targetSecret: targetPda }).instruction();
    } else {
      ix = await getProgram().methods.rugPull(targetIndex)
        .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey }).instruction();
    }
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, publicKey, erConnection, getProgram]);

  const reportBody = useCallback(async (bodyIndex: number) => {
    if (!sessionSigner || matchId === null) return;
    const [matchPda] = findGameMatchPda(matchId);
    const ix = await getProgram().methods.reportBody(bodyIndex)
      .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey }).instruction();
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, erConnection, getProgram]);

  const callEmergency = useCallback(async () => {
    if (!sessionSigner || matchId === null) return;
    const [matchPda] = findGameMatchPda(matchId);
    const ix = await getProgram().methods.callEmergency()
      .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey }).instruction();
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, erConnection, getProgram]);

  const castVote = useCallback(async (target: number) => {
    if (!sessionSigner || matchId === null || !publicKey) return;
    const [matchPda] = findGameMatchPda(matchId);
    let ix;
    if (isPer) {
      const wallets = await getPlayerWallets();
      const secretPdas = wallets.map((w) => findPlayerSecretPda(matchId, w)[0]);
      ix = await getProgram().methods.castVote(target)
        .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey, playerSecret0: secretPdas[0], playerSecret1: secretPdas[1], playerSecret2: secretPdas[2], playerSecret3: secretPdas[3], playerSecret4: secretPdas[4] }).instruction();
    } else {
      ix = await getProgram().methods.castVote(target)
        .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey }).instruction();
    }
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, publicKey, erConnection, getProgram, getPlayerWallets]);

  const endVoting = useCallback(async () => {
    if (!sessionSigner || matchId === null) return;
    const [matchPda] = findGameMatchPda(matchId);
    let ix;
    if (isPer) {
      const wallets = await getPlayerWallets();
      const secretPdas = wallets.map((w) => findPlayerSecretPda(matchId, w)[0]);
      ix = await getProgram().methods.endVoting()
        .accounts({ gameMatch: matchPda, playerSecret0: secretPdas[0], playerSecret1: secretPdas[1], playerSecret2: secretPdas[2], playerSecret3: secretPdas[3], playerSecret4: secretPdas[4] }).instruction();
    } else {
      ix = await getProgram().methods.endVoting().accounts({ gameMatch: matchPda }).instruction();
    }
    await sendSessionTx(erConnection, ix, sessionSigner);
  }, [sessionSigner, matchId, erConnection, getProgram, getPlayerWallets]);

  /** Undelegate all accounts from ER, then close them to return rent */
  const closeMatch = useCallback(async (targetMatchId: number) => {
    if (!publicKey || !sessionSigner) return;
    const program = getProgram();
    const [matchPda] = findGameMatchPda(targetMatchId);

    try {
      // Step 1: Undelegate everything from ER (tx sent to ER, signed by session key)
      const info = await baseConnection.getAccountInfo(matchPda);
      const isDelegated = info?.owner.toBase58() === "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh";

      if (isDelegated) {
        console.log("Undelegating all accounts from ER...");
        if (isPer) {
          const wallets = await getPlayerWallets();
          const secretPdas = wallets.map((w) => findPlayerSecretPda(targetMatchId, w)[0]);
          const ix = await program.methods.undelegateAll()
            .accounts({
              gameMatch: matchPda,
              playerSecret0: secretPdas[0], playerSecret1: secretPdas[1],
              playerSecret2: secretPdas[2], playerSecret3: secretPdas[3], playerSecret4: secretPdas[4],
              sessionSigner: sessionSigner.publicKey,
            }).instruction();
          await sendSessionTx(erConnection, ix, sessionSigner);
        } else {
          const ix = await program.methods.undelegateMatch()
            .accounts({ gameMatch: matchPda, sessionSigner: sessionSigner.publicKey }).instruction();
          await sendSessionTx(erConnection, ix, sessionSigner);
        }

        // Wait for accounts to return to base layer
        console.log("Waiting for undelegation...");
        for (let i = 0; i < 15; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          const check = await baseConnection.getAccountInfo(matchPda);
          if (check && check.owner.toBase58() !== "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh") {
            console.log("Accounts undelegated!");
            break;
          }
        }
      }

      // Step 2: Close all accounts in one tx
      console.log("Closing accounts...");
      const closeTx = new Transaction();

      if (isPer) {
        const wallets = await getPlayerWallets();
        if (wallets.length > 0) {
          const secretPdas = wallets.map((w) => findPlayerSecretPda(targetMatchId, w)[0]);
          closeTx.add(await program.methods.closePlayerSecrets()
            .accounts({
              host: publicKey,
              playerSecret0: secretPdas[0], playerSecret1: secretPdas[1],
              playerSecret2: secretPdas[2], playerSecret3: secretPdas[3], playerSecret4: secretPdas[4],
            }).instruction());
        }
      }

      closeTx.add(await program.methods.closeMatch()
        .accounts({ host: publicKey, gameMatch: matchPda }).instruction());

      const sig = await sendTransaction(closeTx, baseConnection, { skipPreflight: true });
      await baseConnection.confirmTransaction(sig, "confirmed");
      console.log("All accounts closed, rent returned.");
      sessionStorage.removeItem("who-rug-us-paid-match");
    } catch (e) {
      console.error("Close accounts failed:", e);
    }
  }, [publicKey, sessionSigner, sendTransaction, baseConnection, erConnection, getProgram, getPlayerWallets]);

  return {
    fetchProfile, buildCreateProfileIx, buildUpdateProfileIx, fetchQueue, fetchMatch,
    initializeQueue, joinQueue, delegateMatch, initPrivateAccounts, delegateAndStartGame,
    requestStartVrfBaseLayer, waitForGameReady, requestStartVrf,
    movePlayer, startTask, completeTask, rugPull, reportBody, callEmergency, castVote, endVoting,
    closeMatch,
  };
}
