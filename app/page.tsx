"use client";

import { useState } from "react";
import GameClient from "../components/GameClient";
import { motion } from "motion/react";

export default function Home() {
  const [user, setUser] = useState<any>(null);

  const handleSignIn = () => {
    setUser({
      uid: `wallet-${Math.random().toString(36).substring(7)}`,
      displayName: `Player_${Math.floor(Math.random() * 1000)}`,
    });
  };

  if (user) {
    return <GameClient user={user} />;
  }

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

      <motion.button
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{
          opacity: { delay: 0.5 },
          scale: { type: "spring", stiffness: 400, damping: 10 },
        }}
        whileHover={{
          scale: 1.05,
          boxShadow: "0 0 20px rgba(255, 45, 120, 0.8)",
        }}
        whileTap={{ scale: 0.95 }}
        onClick={handleSignIn}
        className="px-8 py-4 bg-[#FF2D78] text-white font-bold rounded-lg text-xl uppercase tracking-wider z-10 border-2 border-transparent hover:border-white glitch-button"
        data-text="Sign in with wallet"
      >
        Sign in with wallet
      </motion.button>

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
            <img
              src="/assets/solana-logo.svg"
              alt="Solana"
              className="h-6 w-auto opacity-50 hover:opacity-100 transition-all grayscale hover:grayscale-0"
            />
          </a>
          <a href="https://www.magicblock.xyz/" target="_blank" rel="noopener noreferrer">
            <img
              src="/assets/magicblock-logo.svg"
              alt="MagicBlock"
              className="h-8 w-auto opacity-50 hover:opacity-100 transition-all grayscale hover:grayscale-0"
              style={{ filter: "brightness(0) invert(1)" }}
            />
          </a>
        </div>
      </motion.div>
    </div>
  );
}
