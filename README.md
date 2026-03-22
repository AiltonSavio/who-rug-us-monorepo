# WHO RUG US?

A crypto-themed multiplayer social deduction game running fully on-chain via Solana and MagicBlock Ephemeral Rollups. Find the scammer before they rug you.

Built for the **Solana Blitz V2 Hackathon** (Privacy theme).

## Overview

5 players join a match. One is secretly assigned as the **Scammer** (via on-chain VRF), the rest are **Frens**. Frens must complete tasks across themed rooms or identify and vote out the Scammer. The Scammer must eliminate Frens without getting caught.

Every game action (movement, tasks, kills, votes) is a signed transaction on MagicBlock's Ephemeral Rollup for real-time performance. Session keys handle transaction signing so players never see wallet popups during gameplay.

### Privacy via Private Ephemeral Rollups

The game uses MagicBlock's **Private Ephemeral Rollup (PER)** to enforce on-chain privacy:

- **Role Privacy** — Each player's role (Fren/Scammer) is stored in a separate `PlayerSecret` account that only they can read. No one can inspect the blockchain to find the Scammer.
- **Vote Privacy** — Votes are written to private `PlayerSecret` accounts during voting and only revealed when tallied on-chain.
- **Task Privacy** — Task assignments are private, so the Scammer can't track Fren objectives.
- **VRF Randomness** — Role assignment uses MagicBlock's on-chain VRF for verifiable, tamper-proof randomness.

### Rooms

- **Meeting Room** — Central hub where emergency meetings and voting happen
- **DeFi Room** — Swap tokens, provide liquidity
- **NFT Gallery** — Mint NFTs, list on marketplaces
- **Staking Vault** — Stake SOL, manage validators
- **Arcade** — Play games, launch on PSG1
- **Rollup Engine** — Delegate programs, validate blocks
- **Memecoin Lab** — Launch tokens, post alpha

### Gameplay

- **Frens** complete tasks in rooms to win, or vote out the Scammer
- **Scammer** eliminates Frens using the "Rug Pull" ability (30s cooldown)
- **Emergency Meetings** can be called once per player per match from the Meeting Room
- **Body Reports** trigger a meeting when a Fren finds a dead body
- **Voting** requires majority to eject (3 votes with 4-5 alive, 2 with 3 alive)
- **Discussion** happens via decentralized P2P chat (PeerJS) during meetings

## Architecture

```
┌─────────────────────────────────────────────────┐
│                  Base Layer (Solana)             │
│  PlayerProfile, MatchQueue, account creation    │
└──────────────────────┬──────────────────────────┘
                       │ delegate
┌──────────────────────▼──────────────────────────┐
│            Ephemeral Rollup (MagicBlock)         │
│                                                  │
│  GameMatch (PUBLIC)          PlayerSecret × 5    │
│  ├── phase, players         (PRIVATE per-player) │
│  ├── positions (x, z)       ├── role (fren/scam) │
│  ├── alive status           ├── voted_for        │
│  └── meeting state          └── tasks            │
│                                                  │
│  VRF Oracle ──► Role Assignment                  │
│  Session Keys ──► All gameplay transactions      │
└──────────────────────────────────────────────────┘
```

### Feature Flag: `per-enabled`

The program supports two build modes:

- **`anchor build`** (default) — Legacy mode: all data in `GameMatch`, no privacy. Fast local development (1 delegation tx).
- **`cargo build-sbf --features per-enabled`** — PER mode: roles/votes/tasks in private `PlayerSecret` accounts. For devnet deployment with privacy.

## Tech Stack

- **On-Chain:** Anchor (Rust), MagicBlock Ephemeral Rollups SDK, VRF, Access Control
- **Frontend:** Next.js, React Three Fiber, Three.js, Framer Motion, Tailwind CSS
- **Wallet:** Solana Wallet Adapter, Session Keys (per-tab burner wallets for testing)
- **Chat:** PeerJS (P2P, no central server)
- **3D Assets:** Kenney Mini Characters (GLB), Voxel Office Pack (OBJ)

## Project Structure

```
monorepo/
├── app/                          # Frontend (Next.js + React Three Fiber)
│   ├── app/                      # Next.js App Router pages
│   ├── components/               # Game components (3D rendering, UI)
│   │   └── game/                 # TxThroughput overlay, CharacterModel, OfficeMap
│   ├── contexts/                 # Wallet + Solana connection providers
│   ├── hooks/                    # Game state, actions, player secret, room state, tx feed
│   ├── services/solana/          # Config, PDA helpers, IDL
│   └── public/assets/            # 3D models, textures
├── solana-programs/              # Anchor workspace
│   ├── programs/who-rug-us/      # On-chain game logic
│   │   └── src/
│   │       ├── lib.rs            # Instructions (legacy + PER modes via cfg)
│   │       ├── state.rs          # GameMatch, PublicPlayerData, PlayerSecret
│   │       ├── errors.rs         # Custom error codes
│   │       └── constants.rs      # Game constants, room data, seats
│   └── Anchor.toml
└── README.md
```

## Getting Started

**Prerequisites:** Node.js 18+, Rust, Solana CLI, Anchor CLI, MagicBlock CLI (`mb-test-validator`, `ephemeral-validator`, `vrf-oracle-debug`)

### Local Development (Legacy Mode)

#### 1. Build the Solana program

```bash
cd solana-programs
anchor build
cp target/idl/who_rug_us.json ../app/services/solana/idl.json
```

#### 2. Install frontend dependencies

```bash
cd app
npm install
```

#### 3. Start the local stack (4 terminals)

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
NEXT_PUBLIC_SHOW_BURNER=true npm run dev
```

#### 4. Open `http://localhost:3000`

Use the "Dev: Burner Wallet" button to create throwaway wallets (one per browser tab). Open 5 tabs to test with 5 players.

### Devnet Deployment (PER Mode)

```bash
# Build with privacy features
cd solana-programs
cargo build-sbf --features per-enabled
cp target/idl/who_rug_us.json ../app/services/solana/idl.json

# Deploy
solana program deploy target/deploy/who_rug_us.so \
  --program-id BceaWhVYrWhRZVzaoKubsurGbLuwkVaqfmJieLgzZvkr --url devnet
```

Create `app/.env.local`:

```
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
NEXT_PUBLIC_ER_RPC_URL=https://devnet.magicblock.app
NEXT_PUBLIC_ER_WS_URL=wss://devnet.magicblock.app
NEXT_PUBLIC_TEE_RPC_URL=https://devnet.magicblock.app
NEXT_PUBLIC_PROGRAM_ID=BceaWhVYrWhRZVzaoKubsurGbLuwkVaqfmJieLgzZvkr
NEXT_PUBLIC_VRF_ORACLE_QUEUE=5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc
NEXT_PUBLIC_SHOW_BURNER=true
```

## On-Chain Instructions

### Shared (both modes)

| Instruction        | Description                     | Layer |
| ------------------ | ------------------------------- | ----- |
| `initialize_queue` | One-time setup for match queue  | Base  |
| `create_profile`   | Create player profile           | Base  |
| `update_profile`   | Update name or session key      | Base  |
| `create_match`     | Create a new match              | Base  |
| `join_match`       | Join an existing match          | Base  |
| `delegate_match`   | Delegate match to ER            | Base  |
| `move_player`      | Update player position          | ER    |
| `report_body`      | Report dead body, start meeting | ER    |
| `call_emergency`   | Emergency meeting (once/player) | ER    |
| `undelegate_match` | Return state to base layer      | ER    |
| `close_match`      | Clean up accounts               | Base  |

### PER Mode Only (`per-enabled`)

| Instruction              | Description                            | Layer |
| ------------------------ | -------------------------------------- | ----- |
| `init_player_secrets`    | Create 5 PlayerSecret PDAs             | Base  |
| `delegate_player_secret` | Delegate a PlayerSecret to ER          | Base  |
| `request_start_vrf`      | Request VRF with secret accounts       | ER    |
| `consume_start_vrf`      | VRF callback: roles → secrets          | ER    |
| `start_task`             | Start task (reads from PlayerSecret)   | ER    |
| `complete_task`          | Complete task (writes to PlayerSecret) | ER    |
| `rug_pull`               | Kill fren (role check via secrets)     | ER    |
| `cast_vote`              | Vote (writes to PlayerSecret)          | ER    |
| `end_voting`             | Resolve votes from all secrets         | ER    |

## References

- [Solana](https://solana.com/)
- [MagicBlock](https://www.magicblock.xyz/)
- [MagicBlock Ephemeral Rollups SDK](https://docs.magicblock.gg/pages/private-ephemeral-rollups-pers/how-to-guide/quickstart)
- [PeerJS](https://peerjs.com/)
