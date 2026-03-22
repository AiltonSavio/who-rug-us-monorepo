use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::commit_and_undelegate_accounts;
use ephemeral_vrf_sdk::anchor::vrf;
use ephemeral_vrf_sdk::instructions::{create_request_randomness_ix, RequestRandomnessParams};
use ephemeral_vrf_sdk::types::SerializableAccountMeta;

pub mod constants;
pub mod errors;
pub mod state;

use constants::*;
use errors::*;
use state::*;

declare_id!("BceaWhVYrWhRZVzaoKubsurGbLuwkVaqfmJieLgzZvkr");

fn local_delegate_config(validator: Option<Pubkey>) -> DelegateConfig {
    DelegateConfig {
        validator,
        ..DelegateConfig::default()
    }
}

/// Simple XorShift PRNG for deterministic randomness from VRF seed
struct Rng {
    state: u64,
}

impl Rng {
    fn new(seed: &[u8; 32]) -> Self {
        let mut s: u64 = 0;
        for i in 0..8 {
            s |= (seed[i] as u64) << (i * 8);
        }
        if s == 0 {
            s = 1;
        }
        Rng { state: s }
    }

    fn next(&mut self) -> u64 {
        self.state ^= self.state << 13;
        self.state ^= self.state >> 7;
        self.state ^= self.state << 17;
        self.state
    }

    fn next_range(&mut self, max: u64) -> u64 {
        self.next() % max
    }
}

/// Check win conditions; returns true if game ended.
fn check_win_conditions(game_match: &mut GameMatch) -> bool {
    if game_match.phase == GamePhase::Ended {
        return true;
    }

    let mut alive_frens: u8 = 0;
    let mut alive_scammers: u8 = 0;

    for p in &game_match.players {
        if p.is_alive {
            match p.role {
                PlayerRole::Scammer => alive_scammers += 1,
                PlayerRole::Fren => alive_frens += 1,
                _ => {}
            }
        }
    }

    // Scammer eliminated
    if alive_scammers == 0 {
        game_match.phase = GamePhase::Ended;
        game_match.winner = Winner::Frens;
        return true;
    }

    // Scammer outnumbers frens
    if alive_scammers >= alive_frens {
        game_match.phase = GamePhase::Ended;
        game_match.winner = Winner::Scammer;
        return true;
    }

    // All fren tasks complete
    let mut total_fren_tasks: u32 = 0;
    let mut completed_fren_tasks: u32 = 0;
    for p in &game_match.players {
        if p.role == PlayerRole::Fren {
            total_fren_tasks += p.tasks.len() as u32;
            completed_fren_tasks += p.tasks.iter().filter(|t| t.completed).count() as u32;
        }
    }
    if total_fren_tasks > 0 && completed_fren_tasks == total_fren_tasks {
        game_match.phase = GamePhase::Ended;
        game_match.winner = Winner::Frens;
        return true;
    }

    false
}

/// Seat alive players around the meeting table
fn seat_players(game_match: &mut GameMatch) {
    let mut seat_idx: usize = 0;
    for p in game_match.players.iter_mut() {
        if p.is_alive && seat_idx < SEATS.len() {
            p.x = SEATS[seat_idx].0;
            p.z = SEATS[seat_idx].1;
            p.facing = SEATS[seat_idx].2;
            seat_idx += 1;
        }
    }
}

/// Find player index by session signer
fn find_player_by_session(game_match: &GameMatch, signer: &Pubkey) -> Result<usize> {
    game_match
        .players
        .iter()
        .position(|p| p.session_signer == *signer)
        .ok_or_else(|| WhoRugUsError::Unauthorized.into())
}

/// Resolve voting: tally votes, eject if majority
fn resolve_voting(game_match: &mut GameMatch) {
    let alive_count = game_match.players.iter().filter(|p| p.is_alive).count();
    let majority_needed: u8 = if alive_count <= 3 { 2 } else { 3 };

    // Count votes per target
    let mut vote_counts = [0u8; MAX_PLAYERS + 1]; // index 0..4 = players, 5 = skip
    for p in &game_match.players {
        if p.is_alive && p.has_voted && p.voted_for >= 0 {
            let target = p.voted_for as usize;
            if target < vote_counts.len() {
                vote_counts[target] += 1;
            }
        }
    }

    // Find max votes (excluding skip = index 5)
    let mut max_votes: u8 = 0;
    let mut ejected_idx: i8 = -1;
    let mut tie = false;

    for i in 0..MAX_PLAYERS {
        if vote_counts[i] > max_votes {
            max_votes = vote_counts[i];
            ejected_idx = i as i8;
            tie = false;
        } else if vote_counts[i] == max_votes && max_votes > 0 {
            tie = true;
        }
    }

    let has_majority = !tie && ejected_idx >= 0 && max_votes >= majority_needed;

    if has_majority {
        let idx = ejected_idx as usize;
        if idx < game_match.players.len() {
            game_match.players[idx].is_alive = false;
            game_match.ejected_player_index = ejected_idx;
        }
    } else {
        game_match.ejected_player_index = -1;
    }

    // Check win conditions; if no win, return to playing
    if !check_win_conditions(game_match) {
        seat_players(game_match);
        game_match.phase = GamePhase::Playing;
    }
}

// ============================================================================
// PROGRAM
// ============================================================================

#[ephemeral]
#[program]
pub mod who_rug_us {
    use super::*;

    // --- Queue Management ---

    pub fn initialize_queue(ctx: Context<InitializeQueue>) -> Result<()> {
        let queue = &mut ctx.accounts.match_queue;
        queue.current_match_id = 0;
        queue.next_match_id = 1;
        queue.bump = ctx.bumps.match_queue;
        Ok(())
    }

    // --- Player Profile ---

    pub fn create_profile(
        ctx: Context<CreateProfile>,
        name: String,
        session_signer: Pubkey,
    ) -> Result<()> {
        require!(name.len() <= 16, WhoRugUsError::NameTooLong);
        let profile = &mut ctx.accounts.player_profile;
        profile.wallet = ctx.accounts.player.key();
        profile.session_signer = session_signer;
        profile.name = name;
        profile.bump = ctx.bumps.player_profile;
        Ok(())
    }

    pub fn update_profile(
        ctx: Context<UpdateProfile>,
        name: Option<String>,
        session_signer: Option<Pubkey>,
    ) -> Result<()> {
        let profile = &mut ctx.accounts.player_profile;
        if let Some(n) = name {
            require!(n.len() <= 16, WhoRugUsError::NameTooLong);
            profile.name = n;
        }
        if let Some(s) = session_signer {
            profile.session_signer = s;
        }
        Ok(())
    }

    // --- Match Lifecycle ---

    pub fn create_match(ctx: Context<CreateMatch>) -> Result<()> {
        let queue = &mut ctx.accounts.match_queue;
        let match_id = queue.next_match_id;
        queue.next_match_id += 1;
        queue.current_match_id = match_id;

        let game_match = &mut ctx.accounts.game_match;
        game_match.match_id = match_id;
        game_match.host = ctx.accounts.host.key();
        game_match.phase = GamePhase::Lobby;
        game_match.player_count = 0;
        game_match.winner = Winner::None;
        game_match.meeting_start_slot = 0;
        game_match.meeting_reason = String::new();
        game_match.ejected_player_index = -1;
        game_match.last_rug_slot = 0;
        game_match.bump = ctx.bumps.game_match;
        game_match.vrf_randomness = [0u8; 32];
        game_match.vrf_nonce = 0;
        game_match.vrf_status = VrfStatus::None;
        game_match.players = Vec::new();

        Ok(())
    }

    pub fn join_match(ctx: Context<JoinMatch>) -> Result<()> {
        let profile = &ctx.accounts.player_profile;
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Lobby, WhoRugUsError::NotInLobby);
        require!(
            (game_match.player_count as usize) < MAX_PLAYERS,
            WhoRugUsError::GameFull
        );

        let color_index = game_match.player_count;
        let player = PlayerData {
            wallet: profile.wallet,
            session_signer: profile.session_signer,
            color_index,
            name: profile.name.clone(),
            role: PlayerRole::Unassigned,
            is_alive: true,
            x: 0,
            z: 0,
            facing: 0,
            has_voted: false,
            has_called_emergency: false,
            voted_for: -1,
            tasks: Vec::new(),
        };
        game_match.players.push(player);
        game_match.player_count += 1;

        Ok(())
    }

    // --- Delegation ---

    pub fn delegate_match(ctx: Context<DelegateMatchCtx>, validator: Option<Pubkey>) -> Result<()> {
        let match_id = {
            let data = ctx.accounts.game_match.try_borrow_data()?;
            let game_match = GameMatch::try_deserialize(&mut &data[..])?;
            game_match.match_id
        };

        ctx.accounts.delegate_game_match(
            &ctx.accounts.host,
            &[GAME_MATCH_SEED, &match_id.to_le_bytes()],
            local_delegate_config(validator),
        )?;
        Ok(())
    }

    // --- VRF: Start Game ---

    pub fn request_start_vrf(ctx: Context<RequestStartVrf>) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(
            game_match.player_count as usize == MAX_PLAYERS,
            WhoRugUsError::GameNotFull
        );
        require!(
            game_match.vrf_status == VrfStatus::None,
            WhoRugUsError::VrfAlreadyRequested
        );

        game_match.vrf_status = VrfStatus::Requested;
        game_match.vrf_nonce += 1;

        let ix = create_request_randomness_ix(RequestRandomnessParams {
            payer: ctx.accounts.payer.key(),
            oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: crate::ID,
            callback_discriminator: instruction::ConsumeStartVrf::DISCRIMINATOR.to_vec(),
            caller_seed: [game_match.vrf_nonce as u8; 32],
            accounts_metas: Some(vec![SerializableAccountMeta {
                pubkey: ctx.accounts.game_match.key(),
                is_signer: false,
                is_writable: true,
            }]),
            ..Default::default()
        });

        ctx.accounts
            .invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;

        Ok(())
    }

    pub fn consume_start_vrf(
        ctx: Context<ConsumeStartVrf>,
        randomness: [u8; 32],
    ) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        game_match.vrf_randomness = randomness;
        game_match.vrf_status = VrfStatus::Fulfilled;
        assign_roles_and_tasks(game_match, &randomness);
        Ok(())
    }

    // --- Gameplay Actions ---

    pub fn move_player(ctx: Context<GameAction>, x: i16, z: i16) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);

        let idx = find_player_by_session(game_match, &ctx.accounts.session_signer.key())?;
        require!(game_match.players[idx].is_alive, WhoRugUsError::PlayerDead);

        game_match.players[idx].x = x;
        game_match.players[idx].z = z;
        Ok(())
    }


    pub fn start_task(ctx: Context<GameAction>, task_index: u8) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);

        let idx = find_player_by_session(game_match, &ctx.accounts.session_signer.key())?;
        require!(game_match.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(
            (task_index as usize) < game_match.players[idx].tasks.len(),
            WhoRugUsError::InvalidTaskIndex
        );
        require!(
            !game_match.players[idx].tasks[task_index as usize].completed,
            WhoRugUsError::TaskAlreadyCompleted
        );

        // Proximity check — must be near the task location
        let task = &game_match.players[idx].tasks[task_index as usize];
        let dx = (game_match.players[idx].x as i32 - task.x as i32).abs();
        let dz = (game_match.players[idx].z as i32 - task.z as i32).abs();
        let dist_sq = dx * dx + dz * dz;
        require!(dist_sq < TASK_RANGE_FP * TASK_RANGE_FP, WhoRugUsError::OutOfRange);

        let clock = Clock::get()?;
        game_match.players[idx].tasks[task_index as usize].started_slot = clock.slot;
        Ok(())
    }

    pub fn complete_task(ctx: Context<GameAction>, task_index: u8) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);

        let idx = find_player_by_session(game_match, &ctx.accounts.session_signer.key())?;
        require!(game_match.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(
            (task_index as usize) < game_match.players[idx].tasks.len(),
            WhoRugUsError::InvalidTaskIndex
        );
        require!(
            !game_match.players[idx].tasks[task_index as usize].completed,
            WhoRugUsError::TaskAlreadyCompleted
        );

        // Must have been started
        let started = game_match.players[idx].tasks[task_index as usize].started_slot;
        require!(started > 0, WhoRugUsError::TaskNotStarted);

        // Must have waited the required duration
        let clock = Clock::get()?;
        require!(
            clock.slot >= started + TASK_DURATION_SLOTS,
            WhoRugUsError::TaskNotReady
        );

        game_match.players[idx].tasks[task_index as usize].completed = true;
        check_win_conditions(game_match);
        Ok(())
    }

    pub fn rug_pull(ctx: Context<GameAction>, target_index: u8) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);

        let idx = find_player_by_session(game_match, &ctx.accounts.session_signer.key())?;
        require!(game_match.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(
            game_match.players[idx].role == PlayerRole::Scammer,
            WhoRugUsError::NotScammer
        );

        let ti = target_index as usize;
        require!(ti < game_match.players.len(), WhoRugUsError::InvalidPlayerIndex);
        require!(game_match.players[ti].is_alive, WhoRugUsError::TargetAlreadyDead);
        require!(
            game_match.players[ti].role != PlayerRole::Scammer,
            WhoRugUsError::CannotRugScammer
        );

        // Cooldown check
        let clock = Clock::get()?;
        require!(
            clock.slot >= game_match.last_rug_slot + RUG_COOLDOWN_SLOTS,
            WhoRugUsError::RugCooldown
        );

        // Distance check (Euclidean squared in fixed-point)
        let dx = (game_match.players[idx].x as i32 - game_match.players[ti].x as i32).abs();
        let dz = (game_match.players[idx].z as i32 - game_match.players[ti].z as i32).abs();
        let dist_sq = dx * dx + dz * dz;
        require!(
            dist_sq < RUG_RANGE_FP * RUG_RANGE_FP,
            WhoRugUsError::OutOfRange
        );

        game_match.players[ti].is_alive = false;
        game_match.last_rug_slot = clock.slot;
        check_win_conditions(game_match);
        Ok(())
    }

    pub fn report_body(ctx: Context<GameAction>, body_index: u8) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);

        let idx = find_player_by_session(game_match, &ctx.accounts.session_signer.key())?;
        require!(game_match.players[idx].is_alive, WhoRugUsError::PlayerDead);

        let bi = body_index as usize;
        require!(bi < game_match.players.len(), WhoRugUsError::InvalidPlayerIndex);
        require!(!game_match.players[bi].is_alive, WhoRugUsError::TargetNotDead);

        // Distance check — must be near the body
        let dx = (game_match.players[idx].x as i32 - game_match.players[bi].x as i32).abs();
        let dz = (game_match.players[idx].z as i32 - game_match.players[bi].z as i32).abs();
        let dist_sq = dx * dx + dz * dz;
        require!(dist_sq < RUG_RANGE_FP * RUG_RANGE_FP, WhoRugUsError::OutOfRange);

        let reporter_name = game_match.players[idx].name.clone();
        start_meeting(game_match, format!("Incident reported by {}", reporter_name))?;
        Ok(())
    }

    pub fn call_emergency(ctx: Context<GameAction>) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);

        let idx = find_player_by_session(game_match, &ctx.accounts.session_signer.key())?;
        require!(game_match.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(
            !game_match.players[idx].has_called_emergency,
            WhoRugUsError::AlreadyCalledEmergency
        );

        let px = game_match.players[idx].x;
        let pz = game_match.players[idx].z;
        require!(
            px.abs() <= MEETING_ROOM_BOUNDS_FP && pz.abs() <= MEETING_ROOM_BOUNDS_FP,
            WhoRugUsError::NotInMeetingRoom
        );

        game_match.players[idx].has_called_emergency = true;
        let caller_name = game_match.players[idx].name.clone();
        start_meeting(game_match, format!("Emergency meeting called by {}", caller_name))?;
        Ok(())
    }

    pub fn cast_vote(ctx: Context<GameAction>, target: i8) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Voting, WhoRugUsError::NotVoting);

        let idx = find_player_by_session(game_match, &ctx.accounts.session_signer.key())?;
        require!(game_match.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(!game_match.players[idx].has_voted, WhoRugUsError::AlreadyVoted);

        // Validate target: 0..4 = player indices, 5 = skip
        if target >= 0 && target < MAX_PLAYERS as i8 {
            let ti = target as usize;
            require!(ti < game_match.players.len(), WhoRugUsError::InvalidVoteTarget);
            require!(game_match.players[ti].is_alive, WhoRugUsError::InvalidVoteTarget);
            require!(ti != idx, WhoRugUsError::InvalidVoteTarget);
        } else if target != 5 {
            return err!(WhoRugUsError::InvalidVoteTarget);
        }

        game_match.players[idx].has_voted = true;
        game_match.players[idx].voted_for = target;

        // Auto-resolve if all alive voted
        let all_voted = game_match
            .players
            .iter()
            .filter(|p| p.is_alive)
            .all(|p| p.has_voted);

        if all_voted {
            resolve_voting(game_match);
        }

        Ok(())
    }

    /// Permissionless: anyone can end voting when timer expires
    pub fn end_voting(ctx: Context<EndVotingCtx>) -> Result<()> {
        let game_match = &mut ctx.accounts.game_match;
        require!(game_match.phase == GamePhase::Voting, WhoRugUsError::NotVoting);

        let clock = Clock::get()?;
        require!(
            clock.slot >= game_match.meeting_start_slot + VOTING_DURATION_SLOTS,
            WhoRugUsError::VotingTimerNotExpired
        );

        resolve_voting(game_match);
        Ok(())
    }

    // --- Undelegation ---

    pub fn undelegate_match(ctx: Context<UndelegateMatchCtx>) -> Result<()> {
        commit_and_undelegate_accounts(
            &ctx.accounts.session_signer,
            vec![&ctx.accounts.game_match.to_account_info()],
            &ctx.accounts.magic_context,
            &ctx.accounts.magic_program,
        )?;
        Ok(())
    }

    pub fn close_match(_ctx: Context<CloseMatch>) -> Result<()> {
        Ok(())
    }
}

fn assign_roles_and_tasks(game_match: &mut GameMatch, seed: &[u8; 32]) {
    let mut rng = Rng::new(seed);

    // Assign scammer
    let scammer_idx = rng.next_range(game_match.player_count as u64) as usize;
    for (i, p) in game_match.players.iter_mut().enumerate() {
        p.role = if i == scammer_idx {
            PlayerRole::Scammer
        } else {
            PlayerRole::Fren
        };
        p.is_alive = true;
    }

    // Assign tasks to each player (4 tasks, max 2 per room)
    for p in game_match.players.iter_mut() {
        // Shuffle task indices uniquely per player
        let mut task_indices: [u8; 18] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
        for i in (1..18).rev() {
            let j = rng.next_range((i + 1) as u64) as usize;
            task_indices.swap(i, j);
        }

        p.tasks.clear();
        let mut room_count = [0u8; 6];
        let mut assigned = 0u8;

        for &ti in &task_indices {
            if assigned >= TASKS_PER_PLAYER as u8 {
                break;
            }
            let (task_id, room_idx) = TASKS[ti as usize];
            if room_count[room_idx as usize] < 2 {
                let room = ROOM_DATA[room_idx as usize];
                let corner = rng.next_range(4) as usize;
                let offset_x: i16 = if corner % 2 == 0 { -1 } else { 1 };
                let offset_z: i16 = if corner < 2 { -1 } else { 1 };
                let task_x = room.0 + offset_x * (room.2 - 15);
                let task_z = room.1 + offset_z * (room.3 - 15);

                p.tasks.push(TaskData {
                    task_index: task_id,
                    completed: false,
                    started_slot: 0,
                    x: task_x,
                    z: task_z,
                });
                room_count[room_idx as usize] += 1;
                assigned += 1;
            }
        }
    }

    game_match.phase = GamePhase::Playing;
    seat_players(game_match);
}

fn start_meeting(game_match: &mut GameMatch, reason: String) -> Result<()> {
    let clock = Clock::get()?;
    game_match.phase = GamePhase::Voting;
    game_match.meeting_reason = reason;
    game_match.meeting_start_slot = clock.slot;
    game_match.ejected_player_index = -1;

    for p in game_match.players.iter_mut() {
        p.has_voted = false;
        p.voted_for = -1;
    }

    seat_players(game_match);
    Ok(())
}

// ============================================================================
// CONTEXT STRUCTS
// ============================================================================

#[derive(Accounts)]
pub struct InitializeQueue<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init,
        payer = payer,
        space = 8 + MatchQueue::INIT_SPACE,
        seeds = [MATCH_QUEUE_SEED],
        bump,
    )]
    pub match_queue: Account<'info, MatchQueue>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CreateProfile<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(
        init,
        payer = player,
        space = 8 + PlayerProfile::INIT_SPACE,
        seeds = [PLAYER_PROFILE_SEED, player.key().as_ref()],
        bump,
    )]
    pub player_profile: Account<'info, PlayerProfile>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateProfile<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(
        mut,
        seeds = [PLAYER_PROFILE_SEED, player.key().as_ref()],
        bump = player_profile.bump,
    )]
    pub player_profile: Account<'info, PlayerProfile>,
}

#[derive(Accounts)]
pub struct CreateMatch<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(
        mut,
        seeds = [MATCH_QUEUE_SEED],
        bump = match_queue.bump,
    )]
    pub match_queue: Account<'info, MatchQueue>,
    #[account(
        init,
        payer = host,
        space = 8 + GameMatch::INIT_SPACE,
        seeds = [GAME_MATCH_SEED, &match_queue.next_match_id.to_le_bytes()],
        bump,
    )]
    pub game_match: Account<'info, GameMatch>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct JoinMatch<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(
        seeds = [PLAYER_PROFILE_SEED, player.key().as_ref()],
        bump = player_profile.bump,
    )]
    pub player_profile: Account<'info, PlayerProfile>,
    #[account(mut)]
    pub game_match: Account<'info, GameMatch>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegateMatchCtx<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(mut, del)]
    /// CHECK: Validated in handler
    pub game_match: AccountInfo<'info>,
}

#[vrf]
#[derive(Accounts)]
pub struct RequestStartVrf<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut)]
    pub game_match: Account<'info, GameMatch>,
    /// CHECK: Oracle queue
    #[account(mut)]
    pub oracle_queue: AccountInfo<'info>,
}

#[derive(Accounts)]
pub struct ConsumeStartVrf<'info> {
    #[cfg_attr(
        not(feature = "mock-vrf"),
        account(address = ephemeral_vrf_sdk::consts::VRF_PROGRAM_IDENTITY)
    )]
    pub vrf_program_identity: Signer<'info>,
    #[account(mut)]
    pub game_match: Account<'info, GameMatch>,
}

#[derive(Accounts)]
pub struct GameAction<'info> {
    #[account(mut)]
    pub game_match: Account<'info, GameMatch>,
    pub session_signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct EndVotingCtx<'info> {
    #[account(mut)]
    pub game_match: Account<'info, GameMatch>,
}

#[commit]
#[derive(Accounts)]
pub struct UndelegateMatchCtx<'info> {
    #[account(mut)]
    /// CHECK: Validated by delegation program
    pub game_match: AccountInfo<'info>,
    #[account(mut)]
    pub session_signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct CloseMatch<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(
        mut,
        close = host,
        has_one = host,
    )]
    pub game_match: Account<'info, GameMatch>,
}
