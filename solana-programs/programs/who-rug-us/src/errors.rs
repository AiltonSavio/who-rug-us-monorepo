use anchor_lang::prelude::*;

#[error_code]
pub enum WhoRugUsError {
    #[msg("Game is not in lobby phase")]
    NotInLobby,
    #[msg("Game is full (max 5 players)")]
    GameFull,
    #[msg("Not authorized")]
    Unauthorized,
    #[msg("Not in playing phase")]
    NotPlaying,
    #[msg("Not in voting phase")]
    NotVoting,
    #[msg("Player is dead")]
    PlayerDead,
    #[msg("Not the scammer")]
    NotScammer,
    #[msg("Rug cooldown active")]
    RugCooldown,
    #[msg("Target out of range")]
    OutOfRange,
    #[msg("Target is not dead")]
    TargetNotDead,
    #[msg("Target is already dead")]
    TargetAlreadyDead,
    #[msg("Already voted")]
    AlreadyVoted,
    #[msg("Already called emergency meeting")]
    AlreadyCalledEmergency,
    #[msg("Not in meeting room")]
    NotInMeetingRoom,
    #[msg("Task already completed")]
    TaskAlreadyCompleted,
    #[msg("Voting timer not expired")]
    VotingTimerNotExpired,
    #[msg("VRF not fulfilled")]
    VrfNotFulfilled,
    #[msg("VRF already requested")]
    VrfAlreadyRequested,
    #[msg("Game not full yet")]
    GameNotFull,
    #[msg("Invalid player index")]
    InvalidPlayerIndex,
    #[msg("Invalid task index")]
    InvalidTaskIndex,
    #[msg("Cannot rug the scammer")]
    CannotRugScammer,
    #[msg("Name too long (max 16 chars)")]
    NameTooLong,
    #[msg("Game already ended")]
    GameAlreadyEnded,
    #[msg("Invalid vote target")]
    InvalidVoteTarget,
    #[msg("Task not started yet")]
    TaskNotStarted,
    #[msg("Task duration not elapsed")]
    TaskNotReady,
    #[msg("Player not found in room")]
    PlayerNotInRoom,
    #[msg("Room is full")]
    RoomFull,
    #[msg("Not in the same room as target")]
    NotInSameRoom,
    #[msg("Player secret wallet mismatch")]
    SecretWalletMismatch,
    #[msg("Match ID mismatch")]
    MatchIdMismatch,
}
