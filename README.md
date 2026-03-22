# WHO RUG US?

A crypto-themed multiplayer social deduction game running fully on-chain via Solana and MagicBlock Ephemeral Rollups. Find the scammer before they rug you.

## Overview

5 players join a match. One is secretly assigned as the **Scammer** (via VRF), the rest are **Frens**. Frens must complete tasks across themed rooms or identify and vote out the Scammer. The Scammer must eliminate Frens without getting caught.

All game state runs on-chain through MagicBlock Ephemeral Rollups for real-time performance (~50ms blocks). Session keys handle transaction signing so players never see wallet popups during gameplay.

### Rooms

- **Meeting Room** — Central octagonal hub where emergency meetings and voting happen
- **DeFi Room (Jupiter)** — Swap tokens, provide liquidity
- **NFT Gallery (Metaplex)** — Mint NFTs, list on marketplaces
- **Staking Vault (Jito)** — Stake SOL, manage validators
- **Arcade (PlaySolana)** — Play games, launch on PSG1
- **Rollup Engine (MagicBlock)** — Delegate programs, validate blocks
- **Memecoin Lab (pump.fun)** — Launch tokens, post alpha

### Gameplay

- **Frens** complete tasks in rooms to win, or vote out the Scammer
- **Scammer** eliminates Frens using the "Rug Pull" ability (30s cooldown)
- **Emergency Meetings** can be called once per player per match from the Meeting Room
- **Body Reports** trigger a meeting when a Fren finds a dead body
- **Voting** requires majority to eject (3 votes with 4-5 alive, 2 with 3 alive)
- **Fog of War** — players can only see inside their current room or corridor

## Tech Stack

- **On-Chain:** Anchor (Rust), MagicBlock Ephemeral Rollups, VRF for randomness
- **Frontend:** Next.js, React Three Fiber, Three.js, Framer Motion, Tailwind CSS
- **Wallet:** Solana Wallet Adapter (Phantom), Session Keys
- **3D Assets:** Kenney Mini Characters (GLB), Voxel Office Pack (OBJ)

## Project Structure

```
monorepo/
├── app/                          # Frontend (Next.js + React Three Fiber)
│   ├── app/                      # Next.js App Router pages
│   ├── components/               # Game components (3D rendering, UI)
│   ├── contexts/                 # Wallet + Solana connection providers
│   ├── hooks/                    # Session signer, game state, game actions
│   ├── services/solana/          # Config, PDA helpers, IDL, tx builders
│   └── public/assets/            # 3D models, textures
├── solana-programs/              # Anchor workspace
│   ├── programs/who-rug-us/      # On-chain game logic
│   │   └── src/
│   │       ├── lib.rs            # All 16 instructions
│   │       ├── state.rs          # GameMatch, PlayerData, TaskData
│   │       ├── errors.rs         # Custom error codes
│   │       └── constants.rs      # Game constants
│   ├── Anchor.toml
│   └── tests/
└── README.md
```

## Getting Started

**Prerequisites:** Node.js 18+, Rust, Solana CLI, Anchor CLI, MagicBlock CLI (`mb-test-validator`, `ephemeral-validator`, `vrf-oracle-debug`)

### 1. Build the Solana program

```bash
cd solana-programs
anchor build
```

### 2. Install frontend dependencies

```bash
cd app
npm install
```

### 3. Start the local stack (4 terminals)

**Terminal 1 — Base validator:**

```bash
cd solana-programs
mb-test-validator --reset --ledger .mb-ledger --rpc-port 8899 --faucet-port 9902 \
  --bpf-program BceaWhVYrWhRZVzaoKubsurGbLuwkVaqfmJieLgzZvkr target/deploy/who_rug_us.so
```

**Terminal 2 — VRF Oracle:**

```bash
VRF_ORACLE_SKIP_PREFLIGHT="true" RPC_URL="http://localhost:8899" WEBSOCKET_URL="ws://localhost:8900" vrf-oracle-debug
```

**Terminal 3 — Ephemeral Rollup:**

```bash
rm -rf /tmp/wru-er-storage && ephemeral-validator \
  --remotes "http://localhost:8899" \
  --remotes "ws://localhost:8900" \
  --listen 127.0.0.1:7799 \
  --storage /tmp/wru-er-storage \
  --reset \
  --lifecycle replica
```

**Terminal 4 — Frontend:**

```bash
cd app
npm run dev
```

### 4. Open `http://localhost:3000`, connect wallet, and play

For local testing, use the "Dev: Burner Wallet" button to create throwaway wallets (one per browser tab). Open 5 tabs to test with 5 players.

**Note:** When restarting the stack, always restart all 3 backend terminals. The ephemeral-validator command includes `rm -rf /tmp/wru-er-storage` to ensure a clean slate.

## On-Chain Instructions

| Instruction         | Description                              | Layer |
| ------------------- | ---------------------------------------- | ----- |
| `initialize_queue`  | One-time setup for match queue           | Base  |
| `create_match`      | Create a new match                       | Base  |
| `join_match`        | Join an existing match                   | Base  |
| `delegate_match`    | Delegate match to ER                     | Base  |
| `request_start_vrf` | Request VRF for scammer selection        | ER    |
| `consume_start_vrf` | VRF callback: assign roles + tasks       | ER    |
| `move_player`       | Update player position (~10Hz)           | ER    |
| `set_moving`        | Update animation state                   | ER    |
| `complete_task`     | Mark task done, check win                | ER    |
| `rug_pull`          | Scammer kills fren (distance + cooldown) | ER    |
| `report_body`       | Report dead body, start meeting          | ER    |
| `call_emergency`    | Emergency meeting (once per player)      | ER    |
| `cast_vote`         | Vote during meeting                      | ER    |
| `end_voting`        | Resolve votes (permissionless)           | ER    |
| `undelegate_match`  | Return state to base layer               | ER    |
| `close_match`       | Clean up accounts                        | Base  |

## References

- [Solana](https://solana.com/)
- [MagicBlock](https://www.magicblock.xyz/)
