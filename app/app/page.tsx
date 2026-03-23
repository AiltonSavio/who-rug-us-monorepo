"use client";

import { useState, useEffect } from "react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { motion } from "motion/react";
import { Keypair, Transaction, SystemProgram } from "@solana/web3.js";
import { useGameWallet } from "@/contexts/GameWalletContext";
import { useGameActions } from "@/hooks/useGameActions";
import { useSolanaConnection } from "@/contexts/SolanaConnectionContext";
import { loadSessionSignerFromStorage, saveSessionSignerToStorage } from "@/hooks/useSessionSigner";
import GameClient from "../components/GameClient";

export default function Home() {
  const {
    connected,
    publicKey,
    disconnect,
    sendTransaction,
    isBurner,
    createBurner,
    isLocalnet,
  } = useGameWallet();
  const { baseConnection } = useSolanaConnection();

  const [playerName, setPlayerName] = useState("");
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [creatingBurner, setCreatingBurner] = useState(false);
  const [profileExists, setProfileExists] = useState(false);
  const [profileChecked, setProfileChecked] = useState(false);
  const [readySigner, setReadySigner] = useState<Keypair | null>(null);

  // Pass readySigner to actions so it can be used for ER transactions
  const actions = useGameActions(null, readySigner);

  // Check if profile exists on-chain when wallet connects
  useEffect(() => {
    if (!connected || !publicKey || profileChecked) return;
    actions
      .fetchProfile()
      .then((profile: any) => {
        if (profile) {
          setProfileExists(true);
          setPlayerName(profile.name);
          const stored = loadSessionSignerFromStorage();
          // Only use stored session key if it matches the on-chain profile
          if (stored && stored.publicKey.toBase58() === profile.sessionSigner.toBase58()) {
            setReadySigner(stored);
          }
          // If mismatched, fall through to "Continue" screen which creates a new one
        }
        setProfileChecked(true);
      })
      .catch(() => setProfileChecked(true));
  }, [connected, publicKey, profileChecked]);

  // Reset state when wallet disconnects
  useEffect(() => {
    if (!connected) {
      setProfileExists(false);
      setProfileChecked(false);
      setReadySigner(null);
      setPlayerName("");
    }
  }, [connected]);

  // Profile exists + session signer ready → go to game
  if (connected && publicKey && profileExists && readySigner) {
    return (
      <GameClient
        user={{
          uid: publicKey.toBase58(),
          displayName: playerName,
        }}
        sessionSigner={readySigner}
      />
    );
  }

  // Profile exists but session signer needs funding (real wallet, new browser)
  if (connected && publicKey && profileExists && !readySigner && profileChecked) {
    const handleFundSession = async () => {
      setCreatingProfile(true);
      try {
        const kp = Keypair.generate();

        // Fund session signer + update on-chain profile with new session key
        const fundIx = SystemProgram.transfer({
          fromPubkey: publicKey,
          toPubkey: kp.publicKey,
          lamports: 200_000_000,
        });
        const updateIx = await actions.buildUpdateProfileIx(undefined, kp.publicKey);
        const tx = new Transaction().add(fundIx);
        if (updateIx) tx.add(updateIx);

        const sig = await sendTransaction(tx, baseConnection);
        await baseConnection.confirmTransaction(sig, "confirmed");
        saveSessionSignerToStorage(kp);
        setReadySigner(kp);
      } catch (e) {
        console.error("Failed to fund session:", e);
      } finally {
        setCreatingProfile(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#0A0E1A] flex flex-col items-center justify-center text-white relative overflow-hidden">
        <motion.h1
          initial={{ opacity: 0, y: -50 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-6xl md:text-8xl font-black mb-8 text-transparent bg-clip-text bg-gradient-to-r from-[#14F195] to-[#00D4FF] glitch-text relative z-10"
          style={{ textShadow: "0 0 20px rgba(20, 241, 149, 0.5)" }}
          data-text="WHO RUG US?"
        >
          WHO RUG US?
        </motion.h1>
        <p className="text-xl mb-8 text-[#00D4FF] font-mono z-10">
          Welcome back, <span className="text-[#14F195]">{playerName}</span>
        </p>
        <motion.button
          whileHover={{ scale: 1.05, boxShadow: "0 0 20px rgba(20, 241, 149, 0.8)" }}
          whileTap={{ scale: 0.95 }}
          onClick={handleFundSession}
          disabled={creatingProfile}
          className="px-8 py-4 bg-[#14F195] text-black font-bold rounded-lg text-xl uppercase tracking-wider glitch-button glitch-button-green disabled:opacity-50 z-10"
          data-text={creatingProfile ? "SETTING UP..." : "CONTINUE"}
        >
          {creatingProfile ? "SETTING UP..." : "CONTINUE"}
        </motion.button>
        <button
          onClick={disconnect}
          className="text-xs text-gray-500 underline hover:text-white transition-colors mt-6 z-10"
        >
          Disconnect wallet
        </button>
      </div>
    );
  }

  const handleCreateProfile = async () => {
    if (!playerName.trim() || creatingProfile || !publicKey) return;
    setCreatingProfile(true);
    try {
      const signer = Keypair.generate();

      const profileIx = await actions.buildCreateProfileIx(
        playerName.trim(),
        signer.publicKey
      );
      if (!profileIx) return;

      const tx = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: publicKey,
          toPubkey: signer.publicKey,
          lamports: 200_000_000,
        }),
        profileIx
      );

      const sig = await sendTransaction(tx, baseConnection);
      await baseConnection.confirmTransaction(sig, "confirmed");

      saveSessionSignerToStorage(signer);

      setReadySigner(signer);
      setProfileExists(true);
    } catch (e) {
      console.error("Failed to create profile:", e);
    } finally {
      setCreatingProfile(false);
    }
  };

  const handleCreateBurner = async () => {
    setCreatingBurner(true);
    try {
      await createBurner();
      setProfileChecked(false);
    } catch (e) {
      console.error("Failed to create burner:", e);
    } finally {
      setCreatingBurner(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0E1A] flex flex-col items-center justify-center text-white relative overflow-hidden">
      <div className="absolute inset-0 bg-[url('https://picsum.photos/seed/cyberpunk/1920/1080')] opacity-10 bg-cover bg-center mix-blend-overlay" />

      <motion.h1
        initial={{ opacity: 0, y: -50 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-6xl md:text-8xl font-black mb-8 text-transparent bg-clip-text bg-gradient-to-r from-[#14F195] to-[#00D4FF] glitch-text relative z-10"
        style={{ textShadow: "0 0 20px rgba(20, 241, 149, 0.5)" }}
        data-text="WHO RUG US?"
      >
        WHO RUG US?
      </motion.h1>

      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.5 }}
        className="text-xl mb-12 text-[#00D4FF] font-mono z-10"
      >
        Find the scammer before they rug you.
      </motion.p>

      {!connected ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
          className="z-10 flex flex-col items-center gap-4"
        >
          <WalletMultiButton
            style={{
              backgroundColor: "#FF2D78",
              fontSize: "1.1rem",
              fontWeight: "bold",
              padding: "16px 32px",
              borderRadius: "8px",
            }}
          />
          {process.env.NEXT_PUBLIC_SHOW_BURNER === "true" && (
            <button
              onClick={handleCreateBurner}
              disabled={creatingBurner}
              className="px-6 py-3 bg-[#FF9900] text-black font-bold rounded-lg text-sm uppercase tracking-wider hover:bg-opacity-80 disabled:opacity-50"
            >
              {creatingBurner ? "Creating..." : "Dev: Burner Wallet"}
            </button>
          )}
        </motion.div>
      ) : !profileChecked ? (
        <div className="z-10 text-[#14F195] font-mono">Checking profile...</div>
      ) : (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="z-10 flex flex-col items-center gap-4"
        >
          <input
            type="text"
            placeholder="Enter your name..."
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value.slice(0, 16))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && playerName.trim()) handleCreateProfile();
            }}
            className="px-4 py-3 bg-[#191c1f] border border-[#14F195]/40 text-white rounded-lg text-center w-64 focus:outline-none focus:border-[#14F195]"
            disabled={creatingProfile}
          />
          <motion.button
            whileHover={{
              scale: 1.05,
              boxShadow: "0 0 20px rgba(20, 241, 149, 0.8)",
            }}
            whileTap={{ scale: 0.95 }}
            onClick={handleCreateProfile}
            disabled={!playerName.trim() || creatingProfile}
            className="px-8 py-4 bg-[#14F195] text-black font-bold rounded-lg text-xl uppercase tracking-wider border-2 border-transparent hover:border-white glitch-button glitch-button-green disabled:opacity-40 disabled:cursor-not-allowed"
            data-text={creatingProfile ? "CREATING..." : "CREATE PROFILE"}
          >
            {creatingProfile ? "CREATING..." : "CREATE PROFILE"}
          </motion.button>
          <p className="text-xs text-gray-500 font-mono mt-2">
            {publicKey?.toBase58().slice(0, 8)}...
            {publicKey?.toBase58().slice(-4)}
            {isBurner && " (burner)"}
          </p>
          <button
            onClick={disconnect}
            className="text-xs text-gray-500 underline hover:text-white transition-colors mt-1"
          >
            Disconnect wallet
          </button>
        </motion.div>
      )}

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 1.2 }}
        className="absolute bottom-8 flex flex-col items-center gap-4 z-10"
      >
        <span className="text-[#00D4FF] font-mono text-xs uppercase tracking-[0.2em] opacity-50">
          Powered by
        </span>
        <div className="flex items-center gap-8">
          <a href="https://solana.com/" target="_blank" rel="noopener noreferrer">
            <img src="/assets/solana-logo.svg" alt="Solana" className="h-6 w-auto opacity-50 hover:opacity-100 transition-all grayscale hover:grayscale-0" />
          </a>
          <a href="https://www.magicblock.xyz/" target="_blank" rel="noopener noreferrer">
            <img src="/assets/magicblock-logo.svg" alt="MagicBlock" className="h-8 w-auto opacity-50 hover:opacity-100 transition-all grayscale hover:grayscale-0" style={{ filter: "brightness(0) invert(1)" }} />
          </a>
        </div>
      </motion.div>
    </div>
  );
}
