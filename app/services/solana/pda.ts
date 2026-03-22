import { PublicKey } from "@solana/web3.js";
import { SOLANA_CONFIG } from "./config";

const GAME_MATCH_SEED = Buffer.from("game_match");
const MATCH_QUEUE_SEED = Buffer.from("match_queue");
const PLAYER_PROFILE_SEED = Buffer.from("player_profile");

export function findPlayerProfilePda(wallet: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [PLAYER_PROFILE_SEED, wallet.toBuffer()],
    SOLANA_CONFIG.programId
  );
}

export function findMatchQueuePda(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [MATCH_QUEUE_SEED],
    SOLANA_CONFIG.programId
  );
}

export function findGameMatchPda(matchId: number | bigint): [PublicKey, number] {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(matchId));
  return PublicKey.findProgramAddressSync(
    [GAME_MATCH_SEED, buf],
    SOLANA_CONFIG.programId
  );
}
