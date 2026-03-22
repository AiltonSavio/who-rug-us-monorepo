use anchor_lang::prelude::*;

pub const GAME_MATCH_SEED: &[u8] = b"game_match";
pub const MATCH_QUEUE_SEED: &[u8] = b"match_queue";
pub const PLAYER_PROFILE_SEED: &[u8] = b"player_profile";
pub const MAX_PLAYERS: usize = 5;
pub const TASKS_PER_PLAYER: usize = 4;

#[cfg(feature = "per-enabled")]
pub const PLAYER_SECRET_SEED: &[u8] = b"player_secret";

// --- Enums ---

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum GamePhase {
    Lobby,
    Playing,
    Voting,
    Ended,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum PlayerRole {
    Unassigned,
    Fren,
    Scammer,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Winner {
    None,
    Frens,
    Scammer,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum VrfStatus {
    None,
    Requested,
    Fulfilled,
}

// --- Data Structs ---

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, InitSpace)]
pub struct TaskData {
    pub task_index: u8,
    pub completed: bool,
    pub started_slot: u64,
    pub x: i16,
    pub z: i16,
}

/// Legacy: all player data in GameMatch (used without per-enabled)
#[cfg(not(feature = "per-enabled"))]
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, InitSpace)]
pub struct PlayerData {
    pub wallet: Pubkey,
    pub session_signer: Pubkey,
    pub color_index: u8,
    #[max_len(16)]
    pub name: String,
    pub role: PlayerRole,
    pub is_alive: bool,
    pub x: i16,
    pub z: i16,
    pub facing: i16,
    pub has_voted: bool,
    pub has_called_emergency: bool,
    pub voted_for: i8,
    #[max_len(4)]
    pub tasks: Vec<TaskData>,
}

/// PER: public player data in GameMatch — positions public, private fields in PlayerSecret
#[cfg(feature = "per-enabled")]
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug, InitSpace)]
pub struct PublicPlayerData {
    pub wallet: Pubkey,
    pub session_signer: Pubkey,
    pub color_index: u8,
    #[max_len(16)]
    pub name: String,
    pub is_alive: bool,
    pub x: i16,
    pub z: i16,
    pub facing: i16,
    pub has_voted: bool,
    pub has_called_emergency: bool,
}

// --- Accounts ---

#[account]
#[derive(InitSpace)]
pub struct PlayerProfile {
    pub wallet: Pubkey,
    pub session_signer: Pubkey,
    #[max_len(16)]
    pub name: String,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct MatchQueue {
    pub current_match_id: u64,
    pub next_match_id: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct GameMatch {
    pub match_id: u64,
    pub host: Pubkey,
    pub phase: GamePhase,
    pub player_count: u8,
    pub winner: Winner,
    pub meeting_start_slot: u64,
    #[max_len(48)]
    pub meeting_reason: String,
    pub ejected_player_index: i8,
    pub last_rug_slot: u64,
    pub bump: u8,

    // VRF
    pub vrf_randomness: [u8; 32],
    pub vrf_nonce: u64,
    pub vrf_status: VrfStatus,

    // Players (max 5)
    #[cfg(not(feature = "per-enabled"))]
    #[max_len(5)]
    pub players: Vec<PlayerData>,

    #[cfg(feature = "per-enabled")]
    #[max_len(5)]
    pub players: Vec<PublicPlayerData>,
}

/// PER-only: private per-player state
#[cfg(feature = "per-enabled")]
#[account]
#[derive(InitSpace)]
pub struct PlayerSecret {
    pub match_id: u64,
    pub wallet: Pubkey,
    pub role: PlayerRole,
    pub voted_for: i8,
    #[max_len(4)]
    pub tasks: Vec<TaskData>,
    pub bump: u8,
}
