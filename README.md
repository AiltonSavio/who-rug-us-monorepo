# WHO RUG US?

A crypto-themed multiplayer social deduction game built on Solana. Find the scammer before they rug you.

## Overview

5 players join a match. One is secretly assigned as the **Scammer**, the rest are **Frens**. Frens must complete tasks across themed rooms or identify and vote out the Scammer. The Scammer must eliminate Frens without getting caught.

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

- **Frontend:** Next.js, React Three Fiber, Three.js, Framer Motion, Tailwind CSS
- **Backend:** Express, Colyseus (real-time multiplayer)
- **3D Assets:** Kenney Mini Characters (GLB), Voxel Office Pack (OBJ)

## Getting Started

**Prerequisites:** Node.js 18+

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the development server:
   ```bash
   npm run dev
   ```

3. Open `http://localhost:3000` in your browser

4. Open 5 browser tabs/windows to test with 5 players

## Project Structure

```
app/                    # Next.js pages
  page.tsx              # Login screen
  map/page.tsx          # Map viewer (debug)
  assets/page.tsx       # Asset gallery (debug)
  characters/page.tsx   # Character picker (debug)
components/
  GameClient.tsx        # Main game component
  game/
    CharacterModel.tsx  # 3D character with animations
    CharacterIcon.tsx   # Character portrait for UI
    OfficeFurniture.tsx # OBJ model loader for furniture
    OfficeMap.tsx        # Room/corridor layout and rendering
server/
  rooms/
    GameRoom.ts         # Game logic (Colyseus room)
    schema/
      GameState.ts      # Synchronized game state
server.ts               # Express + Colyseus + Next.js server
public/assets/
  models/
    characters/         # 5 GLB character models + colormap
    office/             # Voxel office furniture (OBJ + textures)
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | Build for production |
| `npm run start` | Start production server |
| `npm run clean` | Remove `.next` build cache |

## Powered By

- [Solana](https://solana.com/)
- [MagicBlock](https://www.magicblock.xyz/)
