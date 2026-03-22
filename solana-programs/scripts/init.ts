import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import fs from "fs";
import path from "path";

const IDL_PATH = path.join(__dirname, "../target/idl/who_rug_us.json");
const idl = JSON.parse(fs.readFileSync(IDL_PATH, "utf-8"));

const MATCH_QUEUE_SEED = Buffer.from("match_queue");

async function main() {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = new Program(idl, provider) as any;

  const [queuePda] = PublicKey.findProgramAddressSync(
    [MATCH_QUEUE_SEED],
    program.programId
  );

  console.log("Program ID:", program.programId.toBase58());
  console.log("Queue PDA:", queuePda.toBase58());
  console.log("Payer:", provider.wallet.publicKey.toBase58());

  // Check if queue already exists
  try {
    const existing = await program.account.matchQueue.fetch(queuePda);
    console.log("MatchQueue already initialized:");
    console.log("  current_match_id:", existing.currentMatchId.toString());
    console.log("  next_match_id:", existing.nextMatchId.toString());
    return;
  } catch {
    // doesn't exist, create it
  }

  console.log("Initializing MatchQueue...");

  const tx = await program.methods
    .initializeQueue()
    .accounts({
      payer: provider.wallet.publicKey,
      matchQueue: queuePda,
      systemProgram: anchor.web3.SystemProgram.programId,
    })
    .rpc();

  console.log("MatchQueue initialized! tx:", tx);

  const queue = await program.account.matchQueue.fetch(queuePda);
  console.log("  current_match_id:", queue.currentMatchId.toString());
  console.log("  next_match_id:", queue.nextMatchId.toString());
}

main().catch(console.error);
