import { PublicKey, type Commitment } from "@solana/web3.js";

const rpcUrl =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "http://127.0.0.1:8899";
const erRpcUrl =
  process.env.NEXT_PUBLIC_ER_RPC_URL ?? "http://127.0.0.1:7799";
const erWsUrl =
  process.env.NEXT_PUBLIC_ER_WS_URL ?? "ws://127.0.0.1:7800";
const teeRpcUrl =
  process.env.NEXT_PUBLIC_TEE_RPC_URL ?? erRpcUrl; // TEE endpoint for private accounts (defaults to ER on localnet)
const programIdStr =
  process.env.NEXT_PUBLIC_PROGRAM_ID ?? "BceaWhVYrWhRZVzaoKubsurGbLuwkVaqfmJieLgzZvkr";

const isLocal =
  rpcUrl.includes("localhost") || rpcUrl.includes("127.0.0.1");

export const SOLANA_CONFIG = {
  rpcUrl,
  erRpcUrl,
  erWsUrl,
  teeRpcUrl,
  commitment: (isLocal ? "processed" : "confirmed") as Commitment,
  erCommitment: "processed" as Commitment,
  isLocal,
  programId: new PublicKey(programIdStr),
  magic: {
    programId: new PublicKey("Magic11111111111111111111111111111111111111"),
    contextId: new PublicKey("MagicContext1111111111111111111111111111111"),
    // Regular ER validator (for public accounts like GameMatch)
    validator: new PublicKey(
      isLocal
        ? (process.env.NEXT_PUBLIC_LOCAL_ER_VALIDATOR ?? "mAGicPQYBMvcYveUZA5F5UNNwyHvfYh5xkLS2Fr1mev")
        : (process.env.NEXT_PUBLIC_ER_VALIDATOR ?? "MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd")
    ),
    // TEE validator (for private accounts like PlayerSecret)
    teeValidator: isLocal ? null : new PublicKey(
      process.env.NEXT_PUBLIC_TEE_VALIDATOR ?? "FnE6VJT5QNZdedZPnCoLsARgBwoE6DeJNjBs2H1gySXA"
    ),
  },
  permissionProgram: new PublicKey("BTWAqWNBmF2TboMh3fxMJfgR16xGHYD7Kgr2dPwbRPBi"),
  vrfOracleQueue: new PublicKey(
    process.env.NEXT_PUBLIC_VRF_ORACLE_QUEUE ??
      "GKE6d7iv8kCBrsxr78W3xVdjGLLLJnxsGiuzrsZCGEvb"
  ),
};

export const COLORS = ["#14F195", "#FF2D78", "#00D4FF", "#FF9900", "#9932CC"];

export const TASK_NAMES = [
  "Swap SOL for USDC on Jupiter",
  "Add Liquidity to the Pool on Orca",
  "Lend SOL on Kamino",
  "Mint a Collection on Metaplex",
  "List an NFT on Tensor",
  "Place a Bid on Magic Eden",
  "Stake SOL on Jito",
  "Unstake mSOL on Marinade",
  "Deposit into a Sanctum Pool",
  "Mine Resources on Star Atlas",
  "Speedrun a Boss on Aurory",
  "Launch a Game on the PSG1",
  "Delegate Program to the Ephemeral Rollup",
  "Validate Blocks on the ER",
  "Produce a VRF Number on the ER",
  "Launch a Token on Pump.fun",
  "Run a Chart Analysis on DEXScreener",
  "Post Alpha on X",
];

export const ROOM_NAMES = [
  "DeFi Room",
  "NFT Gallery",
  "Staking Vault",
  "Arcade",
  "Rollup Engine",
  "Memecoin Lab",
];

export const TASK_ROOM_MAP: Record<number, string> = {};
// DeFi Room: tasks 0-2, NFT Gallery: 3-5, Staking Vault: 6-8,
// Arcade: 9-11, Rollup Engine: 12-14, Memecoin Lab: 15-17
for (let i = 0; i < 18; i++) {
  TASK_ROOM_MAP[i] = ROOM_NAMES[Math.floor(i / 3)];
}

export const TASK_COLORS: Record<string, string> = {
  "DeFi Room": "#14F195",
  "NFT Gallery": "#FF9900",
  "Staking Vault": "#9932CC",
  "Arcade": "#FFD700",
  "Rollup Engine": "#888888",
  "Memecoin Lab": "#FF2D78",
};
