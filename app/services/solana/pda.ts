import { PublicKey } from "@solana/web3.js";
import { SOLANA_CONFIG } from "./config";

const GAME_MATCH_SEED = Buffer.from("game_match");
const MATCH_QUEUE_SEED = Buffer.from("match_queue");
const PLAYER_PROFILE_SEED = Buffer.from("player_profile");
const PLAYER_SECRET_SEED = Buffer.from("player_secret");
const ROOM_STATE_SEED = Buffer.from("room_state");
const CORRIDOR_STATE_SEED = Buffer.from("corridor_state");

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

export function findPlayerSecretPda(
  matchId: number | bigint,
  playerWallet: PublicKey
): [PublicKey, number] {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(matchId));
  return PublicKey.findProgramAddressSync(
    [PLAYER_SECRET_SEED, buf, playerWallet.toBuffer()],
    SOLANA_CONFIG.programId
  );
}

export function findRoomStatePda(
  matchId: number | bigint,
  roomIndex: number
): [PublicKey, number] {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(matchId));
  return PublicKey.findProgramAddressSync(
    [ROOM_STATE_SEED, buf, Buffer.from([roomIndex])],
    SOLANA_CONFIG.programId
  );
}

export function findCorridorStatePda(
  matchId: number | bigint
): [PublicKey, number] {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(matchId));
  return PublicKey.findProgramAddressSync(
    [CORRIDOR_STATE_SEED, buf],
    SOLANA_CONFIG.programId
  );
}

// Permission Program PDAs (MagicBlock PER)
const PERMISSION_PROGRAM_ID = SOLANA_CONFIG.permissionProgram;

export function findGroupPda(id: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("group:"), id.toBuffer()],
    PERMISSION_PROGRAM_ID
  );
}

export function findPermissionPda(account: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("permission:"), account.toBuffer()],
    PERMISSION_PROGRAM_ID
  );
}
