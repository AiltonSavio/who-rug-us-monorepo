/// Rug pull cooldown in slots (~30 seconds at 50ms/slot on ER)
pub const RUG_COOLDOWN_SLOTS: u64 = 600;

/// Voting phase duration in slots (~60 seconds at 50ms/slot on ER)
pub const VOTING_DURATION_SLOTS: u64 = 1200;

/// Rug pull range: 3.0 units * 10 (fixed-point)
pub const RUG_RANGE_FP: i32 = 30;

/// Meeting room bounds: 11.0 units * 10 (fixed-point)
pub const MEETING_ROOM_BOUNDS_FP: i16 = 110;

/// Task interaction range: 2.0 units * 10 (fixed-point)
pub const TASK_RANGE_FP: i32 = 20;

/// Task duration in slots (~5 seconds at 50ms/slot on ER)
pub const TASK_DURATION_SLOTS: u64 = 100;

/// Room indices
pub const ROOM_CORRIDOR: i8 = -1;
pub const ROOM_MEETING: i8 = 6;

/// Task definitions: (name, room_index)
/// Room indices: 0=DeFi, 1=NFT Gallery, 2=Staking Vault, 3=Arcade, 4=Rollup Engine, 5=Memecoin Lab
pub const TASKS: [(u8, u8); 18] = [
    // DeFi Room (room 0)
    (0, 0),  // "Swap SOL for USDC on Jupiter"
    (1, 0),  // "Add Liquidity to the Pool on Orca"
    (2, 0),  // "Lend SOL on Kamino"
    // NFT Gallery (room 1)
    (3, 1),  // "Mint a Collection on Metaplex"
    (4, 1),  // "List an NFT on Tensor"
    (5, 1),  // "Place a Bid on Magic Eden"
    // Staking Vault (room 2)
    (6, 2),  // "Stake SOL on Jito"
    (7, 2),  // "Unstake mSOL on Marinade"
    (8, 2),  // "Deposit into a Sanctum Pool"
    // Arcade (room 3)
    (9, 3),  // "Mine Resources on Star Atlas"
    (10, 3), // "Speedrun a Boss on Aurory"
    (11, 3), // "Launch a Game on the PSG1"
    // Rollup Engine (room 4)
    (12, 4), // "Delegate Program to the Ephemeral Rollup"
    (13, 4), // "Validate Blocks on the ER"
    (14, 4), // "Produce a VRF Number on the ER"
    // Memecoin Lab (room 5)
    (15, 5), // "Launch a Token on Pump.fun"
    (16, 5), // "Run a Chart Analysis on DEXScreener"
    (17, 5), // "Post Alpha on X"
];

/// Room positions and half-dimensions (fixed-point * 10)
/// (center_x, center_z, half_width, half_depth)
pub const ROOM_DATA: [(i16, i16, i16, i16); 6] = [
    (-319, 0, 70, 70),       // DeFi Room
    (319, 0, 70, 70),        // NFT Gallery
    (-319, 227, 52, 52),     // Staking Vault
    (0, 227, 70, 70),        // Arcade
    (-168, 310, 52, 52),     // Rollup Engine
    (319, 227, 52, 52),      // Memecoin Lab
];

/// Meeting table seat positions (fixed-point * 10) and facing angle (*100)
pub const SEATS: [(i16, i16, i16); 5] = [
    (-35, 0, 157),    // left, facing right (PI/2 * 100)
    (35, 0, -157),    // right, facing left (-PI/2 * 100)
    (-15, -35, 0),    // top-left, facing down
    (15, -35, 0),     // top-right, facing down
    (0, 35, 314),     // bottom, facing up (PI * 100)
];

/// Determine which room a player is in based on their (x, z) position.
/// Returns: 0-5 for game rooms, 6 for meeting room, -1 for corridor
pub fn detect_room(x: i16, z: i16) -> i8 {
    // Check meeting room first (centered at origin)
    if x.abs() <= MEETING_ROOM_BOUNDS_FP && z.abs() <= MEETING_ROOM_BOUNDS_FP {
        return ROOM_MEETING;
    }

    // Check each game room
    for (i, &(cx, cz, hw, hd)) in ROOM_DATA.iter().enumerate() {
        let dx = (x - cx).abs();
        let dz = (z - cz).abs();
        if dx <= hw && dz <= hd {
            return i as i8;
        }
    }

    // Not in any room — corridor
    ROOM_CORRIDOR
}
