use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::commit_and_undelegate_accounts;
#[cfg(feature = "per-enabled")]
use ephemeral_rollups_sdk::access_control::{
    CreateGroupCpiBuilder, CreateGroupInstructionArgs,
    CreatePermissionCpiBuilder, MAGICBLOCK_PERMISSION_PROGRAM_ID,
};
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
    DelegateConfig { validator, ..DelegateConfig::default() }
}

struct Rng { state: u64 }
impl Rng {
    fn new(seed: &[u8; 32]) -> Self {
        let mut s: u64 = 0;
        for i in 0..8 { s |= (seed[i] as u64) << (i * 8); }
        if s == 0 { s = 1; }
        Rng { state: s }
    }
    fn next(&mut self) -> u64 {
        self.state ^= self.state << 13;
        self.state ^= self.state >> 7;
        self.state ^= self.state << 17;
        self.state
    }
    fn next_range(&mut self, max: u64) -> u64 { self.next() % max }
}

// ============================================================================
// LEGACY MODE (no PER)
// ============================================================================
#[cfg(not(feature = "per-enabled"))]
mod legacy {
    use super::*;

    pub fn check_win_conditions(gm: &mut GameMatch) -> bool {
        if gm.phase == GamePhase::Ended { return true; }
        let (mut af, mut as_) = (0u8, 0u8);
        for p in &gm.players {
            if p.is_alive { match p.role { PlayerRole::Scammer => as_ += 1, PlayerRole::Fren => af += 1, _ => {} } }
        }
        if as_ == 0 { gm.phase = GamePhase::Ended; gm.winner = Winner::Frens; return true; }
        if as_ >= af { gm.phase = GamePhase::Ended; gm.winner = Winner::Scammer; return true; }
        let (mut t, mut d) = (0u32, 0u32);
        for p in &gm.players {
            if p.role == PlayerRole::Fren { t += p.tasks.len() as u32; d += p.tasks.iter().filter(|t| t.completed).count() as u32; }
        }
        if t > 0 && d == t { gm.phase = GamePhase::Ended; gm.winner = Winner::Frens; return true; }
        false
    }

    pub fn seat_players(gm: &mut GameMatch) {
        let mut si = 0usize;
        for p in gm.players.iter_mut() {
            if p.is_alive && si < SEATS.len() { p.x = SEATS[si].0; p.z = SEATS[si].1; p.facing = SEATS[si].2; si += 1; }
        }
    }

    pub fn resolve_voting(gm: &mut GameMatch) {
        let alive = gm.players.iter().filter(|p| p.is_alive).count();
        let maj: u8 = if alive <= 3 { 2 } else { 3 };
        let mut vc = [0u8; MAX_PLAYERS + 1];
        for p in &gm.players { if p.is_alive && p.has_voted && p.voted_for >= 0 { let t = p.voted_for as usize; if t < vc.len() { vc[t] += 1; } } }
        let (mut mx, mut ej, mut tie) = (0u8, -1i8, false);
        for i in 0..MAX_PLAYERS {
            if vc[i] > mx { mx = vc[i]; ej = i as i8; tie = false; }
            else if vc[i] == mx && mx > 0 { tie = true; }
        }
        if !tie && ej >= 0 && mx >= maj { let idx = ej as usize; if idx < gm.players.len() { gm.players[idx].is_alive = false; gm.ejected_player_index = ej; } }
        else { gm.ejected_player_index = -1; }
        if !check_win_conditions(gm) { seat_players(gm); gm.phase = GamePhase::Playing; }
    }

    pub fn assign_roles_and_tasks(gm: &mut GameMatch, seed: &[u8; 32]) {
        let mut rng = Rng::new(seed);
        let si = rng.next_range(gm.player_count as u64) as usize;
        for (i, p) in gm.players.iter_mut().enumerate() { p.role = if i == si { PlayerRole::Scammer } else { PlayerRole::Fren }; p.is_alive = true; }
        for p in gm.players.iter_mut() {
            let mut ti: [u8; 18] = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17];
            for i in (1..18).rev() { let j = rng.next_range((i+1) as u64) as usize; ti.swap(i, j); }
            p.tasks.clear(); let mut rc = [0u8; 6]; let mut a = 0u8;
            for &t in &ti {
                if a >= TASKS_PER_PLAYER as u8 { break; }
                let (tid, ri) = TASKS[t as usize];
                if rc[ri as usize] < 2 {
                    let r = ROOM_DATA[ri as usize]; let c = rng.next_range(4) as usize;
                    let ox: i16 = if c % 2 == 0 { -1 } else { 1 }; let oz: i16 = if c < 2 { -1 } else { 1 };
                    p.tasks.push(TaskData { task_index: tid, completed: false, started_slot: 0, x: r.0 + ox*(r.2-15), z: r.1 + oz*(r.3-15) });
                    rc[ri as usize] += 1; a += 1;
                }
            }
        }
        gm.phase = GamePhase::Playing; seat_players(gm);
    }

    pub fn start_meeting(gm: &mut GameMatch, reason: String) -> Result<()> {
        let clock = Clock::get()?;
        gm.phase = GamePhase::Voting; gm.meeting_reason = reason; gm.meeting_start_slot = clock.slot; gm.ejected_player_index = -1;
        for p in gm.players.iter_mut() { p.has_voted = false; p.voted_for = -1; }
        seat_players(gm); Ok(())
    }
}

// ============================================================================
// PER MODE
// ============================================================================
#[cfg(feature = "per-enabled")]
mod per {
    use super::*;

    pub fn check_win_conditions(gm: &mut GameMatch, secrets: &[&Account<PlayerSecret>]) -> bool {
        if gm.phase == GamePhase::Ended { return true; }
        let (mut af, mut as_) = (0u8, 0u8);
        for (i, p) in gm.players.iter().enumerate() {
            if p.is_alive && i < secrets.len() { match secrets[i].role { PlayerRole::Scammer => as_ += 1, PlayerRole::Fren => af += 1, _ => {} } }
        }
        if as_ == 0 { gm.phase = GamePhase::Ended; gm.winner = Winner::Frens; return true; }
        if as_ >= af { gm.phase = GamePhase::Ended; gm.winner = Winner::Scammer; return true; }
        let (mut t, mut d) = (0u32, 0u32);
        for (i, _) in gm.players.iter().enumerate() {
            if i < secrets.len() && secrets[i].role == PlayerRole::Fren {
                t += secrets[i].tasks.len() as u32; d += secrets[i].tasks.iter().filter(|t| t.completed).count() as u32;
            }
        }
        if t > 0 && d == t { gm.phase = GamePhase::Ended; gm.winner = Winner::Frens; return true; }
        false
    }

    pub fn seat_players(gm: &mut GameMatch) {
        let mut si = 0usize;
        for p in gm.players.iter_mut() {
            if p.is_alive && si < SEATS.len() { p.x = SEATS[si].0; p.z = SEATS[si].1; p.facing = SEATS[si].2; si += 1; }
        }
    }

    pub fn resolve_voting(gm: &mut GameMatch, secrets: &mut [&mut Account<PlayerSecret>]) {
        let alive = gm.players.iter().filter(|p| p.is_alive).count();
        let maj: u8 = if alive <= 3 { 2 } else { 3 };
        let mut vc = [0u8; MAX_PLAYERS + 1];
        for (i, p) in gm.players.iter().enumerate() {
            if p.is_alive && p.has_voted && i < secrets.len() {
                let v = secrets[i].voted_for; if v >= 0 { let t = v as usize; if t < vc.len() { vc[t] += 1; } }
            }
        }
        let (mut mx, mut ej, mut tie) = (0u8, -1i8, false);
        for i in 0..MAX_PLAYERS {
            if vc[i] > mx { mx = vc[i]; ej = i as i8; tie = false; }
            else if vc[i] == mx && mx > 0 { tie = true; }
        }
        if !tie && ej >= 0 && mx >= maj { let idx = ej as usize; if idx < gm.players.len() { gm.players[idx].is_alive = false; gm.ejected_player_index = ej; } }
        else { gm.ejected_player_index = -1; }
        for ps in secrets.iter_mut() { ps.voted_for = -1; }
        for p in gm.players.iter_mut() { p.has_voted = false; }
        let sr: Vec<&Account<PlayerSecret>> = secrets.iter().map(|s| &**s).collect();
        if !check_win_conditions(gm, &sr) { seat_players(gm); gm.phase = GamePhase::Playing; }
    }

    pub fn assign_roles_and_tasks(gm: &mut GameMatch, secrets: &mut [&mut Account<PlayerSecret>], seed: &[u8; 32]) {
        let mut rng = Rng::new(seed);
        let si = rng.next_range(gm.player_count as u64) as usize;
        for (i, s) in secrets.iter_mut().enumerate() { s.role = if i == si { PlayerRole::Scammer } else { PlayerRole::Fren }; }
        for p in gm.players.iter_mut() { p.is_alive = true; }
        for s in secrets.iter_mut() {
            let mut ti: [u8; 18] = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17];
            for i in (1..18).rev() { let j = rng.next_range((i+1) as u64) as usize; ti.swap(i, j); }
            s.tasks.clear(); let mut rc = [0u8; 6]; let mut a = 0u8;
            for &t in &ti {
                if a >= TASKS_PER_PLAYER as u8 { break; }
                let (tid, ri) = TASKS[t as usize];
                if rc[ri as usize] < 2 {
                    let r = ROOM_DATA[ri as usize]; let c = rng.next_range(4) as usize;
                    let ox: i16 = if c % 2 == 0 { -1 } else { 1 }; let oz: i16 = if c < 2 { -1 } else { 1 };
                    s.tasks.push(TaskData { task_index: tid, completed: false, started_slot: 0, x: r.0 + ox*(r.2-15), z: r.1 + oz*(r.3-15) });
                    rc[ri as usize] += 1; a += 1;
                }
            }
        }
        gm.phase = GamePhase::Playing; seat_players(gm);
    }

    pub fn start_meeting(gm: &mut GameMatch, reason: String) -> Result<()> {
        let clock = Clock::get()?;
        gm.phase = GamePhase::Voting; gm.meeting_reason = reason; gm.meeting_start_slot = clock.slot; gm.ejected_player_index = -1;
        for p in gm.players.iter_mut() { p.has_voted = false; }
        seat_players(gm); Ok(())
    }
}

fn find_player_by_session(gm: &GameMatch, signer: &Pubkey) -> Result<usize> {
    gm.players.iter().position(|p| p.session_signer == *signer)
        .ok_or_else(|| WhoRugUsError::Unauthorized.into())
}

// ============================================================================
// PROGRAM
// ============================================================================

#[ephemeral]
#[program]
pub mod who_rug_us {
    use super::*;

    // === SHARED ===

    pub fn initialize_queue(ctx: Context<InitializeQueue>) -> Result<()> {
        let q = &mut ctx.accounts.match_queue;
        q.current_match_id = 0; q.next_match_id = 1; q.bump = ctx.bumps.match_queue; Ok(())
    }

    pub fn create_profile(ctx: Context<CreateProfile>, name: String, session_signer: Pubkey) -> Result<()> {
        require!(name.len() <= 16, WhoRugUsError::NameTooLong);
        let p = &mut ctx.accounts.player_profile;
        p.wallet = ctx.accounts.player.key(); p.session_signer = session_signer; p.name = name; p.bump = ctx.bumps.player_profile; Ok(())
    }

    pub fn update_profile(ctx: Context<UpdateProfile>, name: Option<String>, session_signer: Option<Pubkey>) -> Result<()> {
        let p = &mut ctx.accounts.player_profile;
        if let Some(n) = name { require!(n.len() <= 16, WhoRugUsError::NameTooLong); p.name = n; }
        if let Some(s) = session_signer { p.session_signer = s; }
        Ok(())
    }

    pub fn create_match(ctx: Context<CreateMatch>) -> Result<()> {
        let q = &mut ctx.accounts.match_queue;
        let mid = q.next_match_id; q.next_match_id += 1; q.current_match_id = mid;
        let gm = &mut ctx.accounts.game_match;
        gm.match_id = mid; gm.host = ctx.accounts.host.key(); gm.phase = GamePhase::Lobby;
        gm.player_count = 0; gm.winner = Winner::None; gm.meeting_start_slot = 0;
        gm.meeting_reason = String::new(); gm.ejected_player_index = -1; gm.last_rug_slot = 0;
        gm.bump = ctx.bumps.game_match; gm.vrf_randomness = [0u8; 32]; gm.vrf_nonce = 0;
        gm.vrf_status = VrfStatus::None; gm.players = Vec::new(); Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn join_match(ctx: Context<JoinMatch>) -> Result<()> {
        let prof = &ctx.accounts.player_profile;
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Lobby, WhoRugUsError::NotInLobby);
        require!((gm.player_count as usize) < MAX_PLAYERS, WhoRugUsError::GameFull);
        let ci = gm.player_count;
        gm.players.push(PlayerData {
            wallet: prof.wallet, session_signer: prof.session_signer, color_index: ci, name: prof.name.clone(),
            role: PlayerRole::Unassigned, is_alive: true, x: 0, z: 0, facing: 0,
            has_voted: false, has_called_emergency: false, voted_for: -1, tasks: Vec::new(),
        });
        gm.player_count += 1; Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn join_match(ctx: Context<JoinMatch>) -> Result<()> {
        let prof = &ctx.accounts.player_profile;
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Lobby, WhoRugUsError::NotInLobby);
        require!((gm.player_count as usize) < MAX_PLAYERS, WhoRugUsError::GameFull);
        let ci = gm.player_count;
        gm.players.push(PublicPlayerData {
            wallet: prof.wallet, session_signer: prof.session_signer, color_index: ci, name: prof.name.clone(),
            is_alive: true, x: 0, z: 0, facing: 0, has_voted: false, has_called_emergency: false,
        });
        gm.player_count += 1; Ok(())
    }

    pub fn delegate_match(ctx: Context<DelegateMatchCtx>, validator: Option<Pubkey>) -> Result<()> {
        let mid = { let d = ctx.accounts.game_match.try_borrow_data()?; GameMatch::try_deserialize(&mut &d[..])?.match_id };
        ctx.accounts.delegate_game_match(&ctx.accounts.payer, &[GAME_MATCH_SEED, &mid.to_le_bytes()], local_delegate_config(validator))?; Ok(())
    }

    pub fn undelegate_match(ctx: Context<UndelegateMatchCtx>) -> Result<()> {
        commit_and_undelegate_accounts(&ctx.accounts.session_signer, vec![&ctx.accounts.game_match.to_account_info()], &ctx.accounts.magic_context, &ctx.accounts.magic_program)?; Ok(())
    }

    /// Undelegate all accounts (GameMatch + PlayerSecrets) — call when game ends on ER
    #[cfg(feature = "per-enabled")]
    pub fn undelegate_all(ctx: Context<UndelegateAllCtx>) -> Result<()> {
        let mut accounts_to_undelegate = vec![ctx.accounts.game_match.to_account_info()];
        accounts_to_undelegate.push(ctx.accounts.player_secret_0.to_account_info());
        accounts_to_undelegate.push(ctx.accounts.player_secret_1.to_account_info());
        accounts_to_undelegate.push(ctx.accounts.player_secret_2.to_account_info());
        accounts_to_undelegate.push(ctx.accounts.player_secret_3.to_account_info());
        accounts_to_undelegate.push(ctx.accounts.player_secret_4.to_account_info());
        commit_and_undelegate_accounts(
            &ctx.accounts.session_signer,
            accounts_to_undelegate.iter().collect(),
            &ctx.accounts.magic_context,
            &ctx.accounts.magic_program,
        )?;
        Ok(())
    }

    pub fn close_match(_ctx: Context<CloseMatch>) -> Result<()> { Ok(()) }

    /// Close all PlayerSecret accounts for a match, returning rent to the host.
    /// Call after undelegate + game ended.
    #[cfg(feature = "per-enabled")]
    pub fn close_player_secrets(_ctx: Context<ClosePlayerSecrets>) -> Result<()> { Ok(()) }

    // === LEGACY INSTRUCTIONS ===

    #[cfg(not(feature = "per-enabled"))]
    pub fn request_start_vrf(ctx: Context<RequestStartVrfLegacy>) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.player_count as usize == MAX_PLAYERS, WhoRugUsError::GameNotFull);
        require!(gm.vrf_status == VrfStatus::None, WhoRugUsError::VrfAlreadyRequested);
        gm.vrf_status = VrfStatus::Requested; gm.vrf_nonce += 1;
        let ix = create_request_randomness_ix(RequestRandomnessParams {
            payer: ctx.accounts.payer.key(), oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: crate::ID, callback_discriminator: instruction::ConsumeStartVrf::DISCRIMINATOR.to_vec(),
            caller_seed: [gm.vrf_nonce as u8; 32],
            accounts_metas: Some(vec![SerializableAccountMeta { pubkey: ctx.accounts.game_match.key(), is_signer: false, is_writable: true }]),
            ..Default::default()
        });
        ctx.accounts.invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?; Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn consume_start_vrf(ctx: Context<ConsumeStartVrfLegacy>, randomness: [u8; 32]) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        gm.vrf_randomness = randomness; gm.vrf_status = VrfStatus::Fulfilled;
        legacy::assign_roles_and_tasks(gm, &randomness); Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn move_player(ctx: Context<GameAction>, x: i16, z: i16) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        gm.players[idx].x = x; gm.players[idx].z = z; Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn start_task(ctx: Context<GameAction>, task_index: u8) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!((task_index as usize) < gm.players[idx].tasks.len(), WhoRugUsError::InvalidTaskIndex);
        require!(!gm.players[idx].tasks[task_index as usize].completed, WhoRugUsError::TaskAlreadyCompleted);
        let t = &gm.players[idx].tasks[task_index as usize];
        let dx = (gm.players[idx].x as i32 - t.x as i32).abs(); let dz = (gm.players[idx].z as i32 - t.z as i32).abs();
        require!(dx*dx + dz*dz < TASK_RANGE_FP * TASK_RANGE_FP, WhoRugUsError::OutOfRange);
        let clock = Clock::get()?; gm.players[idx].tasks[task_index as usize].started_slot = clock.slot; Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn complete_task(ctx: Context<GameAction>, task_index: u8) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!((task_index as usize) < gm.players[idx].tasks.len(), WhoRugUsError::InvalidTaskIndex);
        require!(!gm.players[idx].tasks[task_index as usize].completed, WhoRugUsError::TaskAlreadyCompleted);
        let started = gm.players[idx].tasks[task_index as usize].started_slot;
        require!(started > 0, WhoRugUsError::TaskNotStarted);
        let clock = Clock::get()?; require!(clock.slot >= started + TASK_DURATION_SLOTS, WhoRugUsError::TaskNotReady);
        gm.players[idx].tasks[task_index as usize].completed = true;
        legacy::check_win_conditions(gm); Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn rug_pull(ctx: Context<GameAction>, target_index: u8) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(gm.players[idx].role == PlayerRole::Scammer, WhoRugUsError::NotScammer);
        let ti = target_index as usize;
        require!(ti < gm.players.len(), WhoRugUsError::InvalidPlayerIndex);
        require!(gm.players[ti].is_alive, WhoRugUsError::TargetAlreadyDead);
        require!(gm.players[ti].role != PlayerRole::Scammer, WhoRugUsError::CannotRugScammer);
        let clock = Clock::get()?; require!(clock.slot >= gm.last_rug_slot + RUG_COOLDOWN_SLOTS, WhoRugUsError::RugCooldown);
        let dx = (gm.players[idx].x as i32 - gm.players[ti].x as i32).abs();
        let dz = (gm.players[idx].z as i32 - gm.players[ti].z as i32).abs();
        require!(dx*dx + dz*dz < RUG_RANGE_FP * RUG_RANGE_FP, WhoRugUsError::OutOfRange);
        gm.players[ti].is_alive = false; gm.last_rug_slot = clock.slot; legacy::check_win_conditions(gm); Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn report_body(ctx: Context<GameAction>, body_index: u8) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        let bi = body_index as usize;
        require!(bi < gm.players.len(), WhoRugUsError::InvalidPlayerIndex);
        require!(!gm.players[bi].is_alive, WhoRugUsError::TargetNotDead);
        let dx = (gm.players[idx].x as i32 - gm.players[bi].x as i32).abs();
        let dz = (gm.players[idx].z as i32 - gm.players[bi].z as i32).abs();
        require!(dx*dx + dz*dz < RUG_RANGE_FP * RUG_RANGE_FP, WhoRugUsError::OutOfRange);
        let name = gm.players[idx].name.clone();
        legacy::start_meeting(gm, format!("Incident reported by {}", name))?; Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn call_emergency(ctx: Context<GameAction>) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(!gm.players[idx].has_called_emergency, WhoRugUsError::AlreadyCalledEmergency);
        require!(gm.players[idx].x.abs() <= MEETING_ROOM_BOUNDS_FP && gm.players[idx].z.abs() <= MEETING_ROOM_BOUNDS_FP, WhoRugUsError::NotInMeetingRoom);
        gm.players[idx].has_called_emergency = true;
        let name = gm.players[idx].name.clone();
        legacy::start_meeting(gm, format!("Emergency meeting called by {}", name))?; Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn cast_vote(ctx: Context<GameAction>, target: i8) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Voting, WhoRugUsError::NotVoting);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(!gm.players[idx].has_voted, WhoRugUsError::AlreadyVoted);
        if target >= 0 && target < MAX_PLAYERS as i8 {
            let ti = target as usize;
            require!(ti < gm.players.len(), WhoRugUsError::InvalidVoteTarget);
            require!(gm.players[ti].is_alive, WhoRugUsError::InvalidVoteTarget);
            require!(ti != idx, WhoRugUsError::InvalidVoteTarget);
        } else if target != 5 { return err!(WhoRugUsError::InvalidVoteTarget); }
        gm.players[idx].has_voted = true; gm.players[idx].voted_for = target;
        if gm.players.iter().filter(|p| p.is_alive).all(|p| p.has_voted) { legacy::resolve_voting(gm); }
        Ok(())
    }

    #[cfg(not(feature = "per-enabled"))]
    pub fn end_voting(ctx: Context<EndVotingLegacy>) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Voting, WhoRugUsError::NotVoting);
        let clock = Clock::get()?; require!(clock.slot >= gm.meeting_start_slot + VOTING_DURATION_SLOTS, WhoRugUsError::VotingTimerNotExpired);
        legacy::resolve_voting(gm); Ok(())
    }

    // === PER INSTRUCTIONS ===

    #[cfg(feature = "per-enabled")]
    pub fn init_player_secrets(ctx: Context<InitPlayerSecrets>) -> Result<()> {
        let gm = &ctx.accounts.game_match;
        let mid = gm.match_id;
        let wallets: Vec<Pubkey> = gm.players.iter().map(|p| p.wallet).collect();
        macro_rules! init_s { ($a:expr, $i:expr, $b:expr) => { $a.match_id = mid; $a.wallet = wallets[$i]; $a.role = PlayerRole::Unassigned; $a.voted_for = -1; $a.tasks = Vec::new(); $a.bump = $b; }; }
        init_s!(ctx.accounts.player_secret_0, 0, ctx.bumps.player_secret_0);
        init_s!(ctx.accounts.player_secret_1, 1, ctx.bumps.player_secret_1);
        init_s!(ctx.accounts.player_secret_2, 2, ctx.bumps.player_secret_2);
        init_s!(ctx.accounts.player_secret_3, 3, ctx.bumps.player_secret_3);
        init_s!(ctx.accounts.player_secret_4, 4, ctx.bumps.player_secret_4);
        Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn delegate_player_secret(ctx: Context<DelegatePlayerSecretCtx>, match_id: u64, player_wallet: Pubkey, validator: Option<Pubkey>) -> Result<()> {
        ctx.accounts.delegate_player_secret(&ctx.accounts.payer, &[PLAYER_SECRET_SEED, &match_id.to_le_bytes(), player_wallet.as_ref()], local_delegate_config(validator))?; Ok(())
    }

    /// Create a Group + Permission for one PlayerSecret so the TEE restricts reads to the owner.
    /// Called once per player after init_player_secrets, before delegation.
    #[cfg(feature = "per-enabled")]
    pub fn create_player_permission(ctx: Context<CreatePlayerPermissionCtx>) -> Result<()> {
        let player_secret = &ctx.accounts.player_secret;
        let match_id = player_secret.match_id;
        let player_wallet = player_secret.wallet;
        let bump = player_secret.bump;

        // CPI: Create Group with members = [player_wallet]
        CreateGroupCpiBuilder::new(&ctx.accounts.permission_program)
            .group(&ctx.accounts.group)
            .payer(&ctx.accounts.payer)
            .system_program(&ctx.accounts.system_program)
            .id(player_secret.key())
            .members(vec![player_wallet])
            .invoke()?;

        // CPI: Create Permission linking player_secret → group
        // PlayerSecret PDA must sign (invoke_signed with PDA seeds)
        let seeds: &[&[u8]] = &[
            PLAYER_SECRET_SEED,
            &match_id.to_le_bytes(),
            player_wallet.as_ref(),
            &[bump],
        ];
        CreatePermissionCpiBuilder::new(&ctx.accounts.permission_program)
            .permission(&ctx.accounts.permission)
            .delegated_account(&ctx.accounts.player_secret.to_account_info())
            .group(&ctx.accounts.group)
            .payer(&ctx.accounts.payer)
            .system_program(&ctx.accounts.system_program)
            .invoke_signed(&[seeds])?;

        Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn request_start_vrf(ctx: Context<RequestStartVrfPer>) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.player_count as usize == MAX_PLAYERS, WhoRugUsError::GameNotFull);
        require!(gm.vrf_status == VrfStatus::None, WhoRugUsError::VrfAlreadyRequested);
        gm.vrf_status = VrfStatus::Requested; gm.vrf_nonce += 1;
        let ix = create_request_randomness_ix(RequestRandomnessParams {
            payer: ctx.accounts.payer.key(), oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: crate::ID, callback_discriminator: instruction::ConsumeStartVrf::DISCRIMINATOR.to_vec(),
            caller_seed: [gm.vrf_nonce as u8; 32],
            accounts_metas: Some(vec![
                SerializableAccountMeta { pubkey: ctx.accounts.game_match.key(), is_signer: false, is_writable: true },
                SerializableAccountMeta { pubkey: ctx.accounts.player_secret_0.key(), is_signer: false, is_writable: true },
                SerializableAccountMeta { pubkey: ctx.accounts.player_secret_1.key(), is_signer: false, is_writable: true },
                SerializableAccountMeta { pubkey: ctx.accounts.player_secret_2.key(), is_signer: false, is_writable: true },
                SerializableAccountMeta { pubkey: ctx.accounts.player_secret_3.key(), is_signer: false, is_writable: true },
                SerializableAccountMeta { pubkey: ctx.accounts.player_secret_4.key(), is_signer: false, is_writable: true },
            ]),
            ..Default::default()
        });
        ctx.accounts.invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?; Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn consume_start_vrf(ctx: Context<ConsumeStartVrfPer>, randomness: [u8; 32]) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        gm.vrf_randomness = randomness; gm.vrf_status = VrfStatus::Fulfilled;
        let mut secrets = [&mut ctx.accounts.player_secret_0, &mut ctx.accounts.player_secret_1, &mut ctx.accounts.player_secret_2, &mut ctx.accounts.player_secret_3, &mut ctx.accounts.player_secret_4];
        per::assign_roles_and_tasks(gm, &mut secrets, &randomness); Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn move_player(ctx: Context<GameAction>, x: i16, z: i16) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        gm.players[idx].x = x; gm.players[idx].z = z; Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn start_task(ctx: Context<TaskAction>, task_index: u8) -> Result<()> {
        let gm = &ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        let ps = &mut ctx.accounts.player_secret;
        require!(ps.wallet == gm.players[idx].wallet, WhoRugUsError::SecretWalletMismatch);
        require!((task_index as usize) < ps.tasks.len(), WhoRugUsError::InvalidTaskIndex);
        require!(!ps.tasks[task_index as usize].completed, WhoRugUsError::TaskAlreadyCompleted);
        let t = &ps.tasks[task_index as usize];
        let dx = (gm.players[idx].x as i32 - t.x as i32).abs(); let dz = (gm.players[idx].z as i32 - t.z as i32).abs();
        require!(dx*dx + dz*dz < TASK_RANGE_FP * TASK_RANGE_FP, WhoRugUsError::OutOfRange);
        let clock = Clock::get()?; ps.tasks[task_index as usize].started_slot = clock.slot; Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn complete_task(ctx: Context<CompleteTaskAction>, task_index: u8) -> Result<()> {
        let gm = &ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        let ps = &mut ctx.accounts.player_secret;
        require!(ps.wallet == gm.players[idx].wallet, WhoRugUsError::SecretWalletMismatch);
        require!((task_index as usize) < ps.tasks.len(), WhoRugUsError::InvalidTaskIndex);
        require!(!ps.tasks[task_index as usize].completed, WhoRugUsError::TaskAlreadyCompleted);
        let started = ps.tasks[task_index as usize].started_slot;
        require!(started > 0, WhoRugUsError::TaskNotStarted);
        let clock = Clock::get()?; require!(clock.slot >= started + TASK_DURATION_SLOTS, WhoRugUsError::TaskNotReady);
        ps.tasks[task_index as usize].completed = true; Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn rug_pull(ctx: Context<RugPullAction>, target_index: u8) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(ctx.accounts.attacker_secret.wallet == gm.players[idx].wallet, WhoRugUsError::SecretWalletMismatch);
        require!(ctx.accounts.attacker_secret.role == PlayerRole::Scammer, WhoRugUsError::NotScammer);
        let ti = target_index as usize;
        require!(ti < gm.players.len(), WhoRugUsError::InvalidPlayerIndex);
        require!(gm.players[ti].is_alive, WhoRugUsError::TargetAlreadyDead);
        require!(ctx.accounts.target_secret.wallet == gm.players[ti].wallet, WhoRugUsError::SecretWalletMismatch);
        require!(ctx.accounts.target_secret.role != PlayerRole::Scammer, WhoRugUsError::CannotRugScammer);
        let clock = Clock::get()?; require!(clock.slot >= gm.last_rug_slot + RUG_COOLDOWN_SLOTS, WhoRugUsError::RugCooldown);
        let dx = (gm.players[idx].x as i32 - gm.players[ti].x as i32).abs();
        let dz = (gm.players[idx].z as i32 - gm.players[ti].z as i32).abs();
        require!(dx*dx + dz*dz < RUG_RANGE_FP * RUG_RANGE_FP, WhoRugUsError::OutOfRange);
        gm.players[ti].is_alive = false; gm.last_rug_slot = clock.slot;
        // Check win conditions (scammer wins if they equal or outnumber frens)
        let secrets_ref: Vec<&Account<PlayerSecret>> = vec![
            &ctx.accounts.attacker_secret, &ctx.accounts.target_secret,
        ];
        // Simple inline check: count alive frens vs scammers using the two secrets we have
        let mut alive_frens: u8 = 0;
        let mut alive_scammers: u8 = 0;
        for p in &gm.players {
            if p.is_alive {
                // Determine role from the secrets we have access to
                if p.wallet == ctx.accounts.attacker_secret.wallet {
                    if ctx.accounts.attacker_secret.role == PlayerRole::Scammer { alive_scammers += 1; } else { alive_frens += 1; }
                } else if p.wallet == ctx.accounts.target_secret.wallet {
                    if ctx.accounts.target_secret.role == PlayerRole::Scammer { alive_scammers += 1; } else { alive_frens += 1; }
                } else {
                    // For other players, assume fren (scammer already accounted for — there's only 1)
                    alive_frens += 1;
                }
            }
        }
        if alive_scammers >= alive_frens {
            gm.phase = GamePhase::Ended;
            gm.winner = Winner::Scammer;
        }
        Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn report_body(ctx: Context<GameAction>, body_index: u8) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        let bi = body_index as usize;
        require!(bi < gm.players.len(), WhoRugUsError::InvalidPlayerIndex);
        require!(!gm.players[bi].is_alive, WhoRugUsError::TargetNotDead);
        let dx = (gm.players[idx].x as i32 - gm.players[bi].x as i32).abs();
        let dz = (gm.players[idx].z as i32 - gm.players[bi].z as i32).abs();
        require!(dx*dx + dz*dz < RUG_RANGE_FP * RUG_RANGE_FP, WhoRugUsError::OutOfRange);
        let name = gm.players[idx].name.clone();
        per::start_meeting(gm, format!("Incident reported by {}", name))?; Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn call_emergency(ctx: Context<GameAction>) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Playing, WhoRugUsError::NotPlaying);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(!gm.players[idx].has_called_emergency, WhoRugUsError::AlreadyCalledEmergency);
        require!(gm.players[idx].x.abs() <= MEETING_ROOM_BOUNDS_FP && gm.players[idx].z.abs() <= MEETING_ROOM_BOUNDS_FP, WhoRugUsError::NotInMeetingRoom);
        gm.players[idx].has_called_emergency = true;
        let name = gm.players[idx].name.clone();
        per::start_meeting(gm, format!("Emergency meeting called by {}", name))?; Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn cast_vote(ctx: Context<CastVoteAction>, target: i8) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Voting, WhoRugUsError::NotVoting);
        let idx = find_player_by_session(gm, &ctx.accounts.session_signer.key())?;
        require!(gm.players[idx].is_alive, WhoRugUsError::PlayerDead);
        require!(!gm.players[idx].has_voted, WhoRugUsError::AlreadyVoted);
        if target >= 0 && target < MAX_PLAYERS as i8 {
            let ti = target as usize;
            require!(ti < gm.players.len(), WhoRugUsError::InvalidVoteTarget);
            require!(gm.players[ti].is_alive, WhoRugUsError::InvalidVoteTarget);
            require!(ti != idx, WhoRugUsError::InvalidVoteTarget);
        } else if target != 5 { return err!(WhoRugUsError::InvalidVoteTarget); }

        // Write vote directly to the indexed secret (not the separate player_secret)
        // to avoid Anchor double-serialization overwrite on auto-resolve
        let mut secrets = [&mut ctx.accounts.player_secret_0, &mut ctx.accounts.player_secret_1, &mut ctx.accounts.player_secret_2, &mut ctx.accounts.player_secret_3, &mut ctx.accounts.player_secret_4];
        require!(idx < secrets.len(), WhoRugUsError::InvalidPlayerIndex);
        require!(secrets[idx].wallet == gm.players[idx].wallet, WhoRugUsError::SecretWalletMismatch);
        secrets[idx].voted_for = target;
        gm.players[idx].has_voted = true;

        if gm.players.iter().filter(|p| p.is_alive).all(|p| p.has_voted) {
            per::resolve_voting(gm, &mut secrets);
        }
        Ok(())
    }

    #[cfg(feature = "per-enabled")]
    pub fn end_voting(ctx: Context<EndVotingAction>) -> Result<()> {
        let gm = &mut ctx.accounts.game_match;
        require!(gm.phase == GamePhase::Voting, WhoRugUsError::NotVoting);
        let clock = Clock::get()?; require!(clock.slot >= gm.meeting_start_slot + VOTING_DURATION_SLOTS, WhoRugUsError::VotingTimerNotExpired);
        let mut secrets = [&mut ctx.accounts.player_secret_0, &mut ctx.accounts.player_secret_1, &mut ctx.accounts.player_secret_2, &mut ctx.accounts.player_secret_3, &mut ctx.accounts.player_secret_4];
        per::resolve_voting(gm, &mut secrets); Ok(())
    }
}

// ============================================================================
// SHARED CONTEXT STRUCTS
// ============================================================================

#[derive(Accounts)]
pub struct InitializeQueue<'info> {
    #[account(mut)] pub payer: Signer<'info>,
    #[account(init, payer = payer, space = 8 + MatchQueue::INIT_SPACE, seeds = [MATCH_QUEUE_SEED], bump)]
    pub match_queue: Account<'info, MatchQueue>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CreateProfile<'info> {
    #[account(mut)] pub player: Signer<'info>,
    #[account(init, payer = player, space = 8 + PlayerProfile::INIT_SPACE, seeds = [PLAYER_PROFILE_SEED, player.key().as_ref()], bump)]
    pub player_profile: Account<'info, PlayerProfile>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateProfile<'info> {
    #[account(mut)] pub player: Signer<'info>,
    #[account(mut, seeds = [PLAYER_PROFILE_SEED, player.key().as_ref()], bump = player_profile.bump)]
    pub player_profile: Account<'info, PlayerProfile>,
}

#[derive(Accounts)]
pub struct CreateMatch<'info> {
    #[account(mut)] pub host: Signer<'info>,
    #[account(mut, seeds = [MATCH_QUEUE_SEED], bump = match_queue.bump)]
    pub match_queue: Account<'info, MatchQueue>,
    #[account(init, payer = host, space = 8 + GameMatch::INIT_SPACE, seeds = [GAME_MATCH_SEED, &match_queue.next_match_id.to_le_bytes()], bump)]
    pub game_match: Account<'info, GameMatch>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct JoinMatch<'info> {
    #[account(mut)] pub player: Signer<'info>,
    #[account(seeds = [PLAYER_PROFILE_SEED, player.key().as_ref()], bump = player_profile.bump)]
    pub player_profile: Account<'info, PlayerProfile>,
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegateMatchCtx<'info> {
    #[account(mut)] pub payer: Signer<'info>,
    #[account(mut, del)] /// CHECK: Validated in handler
    pub game_match: AccountInfo<'info>,
}

#[commit]
#[derive(Accounts)]
pub struct UndelegateMatchCtx<'info> {
    #[account(mut)] /// CHECK: Validated by delegation program
    pub game_match: AccountInfo<'info>,
    #[account(mut)] pub session_signer: Signer<'info>,
}

#[cfg(feature = "per-enabled")]
#[commit]
#[derive(Accounts)]
pub struct UndelegateAllCtx<'info> {
    #[account(mut)] /// CHECK: GameMatch
    pub game_match: AccountInfo<'info>,
    #[account(mut)] /// CHECK: PlayerSecret 0
    pub player_secret_0: AccountInfo<'info>,
    #[account(mut)] /// CHECK: PlayerSecret 1
    pub player_secret_1: AccountInfo<'info>,
    #[account(mut)] /// CHECK: PlayerSecret 2
    pub player_secret_2: AccountInfo<'info>,
    #[account(mut)] /// CHECK: PlayerSecret 3
    pub player_secret_3: AccountInfo<'info>,
    #[account(mut)] /// CHECK: PlayerSecret 4
    pub player_secret_4: AccountInfo<'info>,
    #[account(mut)] pub session_signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct CloseMatch<'info> {
    #[account(mut)] pub host: Signer<'info>,
    #[account(mut, close = host)] pub game_match: Account<'info, GameMatch>,
}

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct ClosePlayerSecrets<'info> {
    #[account(mut)] pub host: Signer<'info>,
    #[account(mut, close = host)] pub player_secret_0: Account<'info, PlayerSecret>,
    #[account(mut, close = host)] pub player_secret_1: Account<'info, PlayerSecret>,
    #[account(mut, close = host)] pub player_secret_2: Account<'info, PlayerSecret>,
    #[account(mut, close = host)] pub player_secret_3: Account<'info, PlayerSecret>,
    #[account(mut, close = host)] pub player_secret_4: Account<'info, PlayerSecret>,
}

// Both legacy and PER use this for move_player, report_body, call_emergency
#[derive(Accounts)]
pub struct GameAction<'info> {
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    pub session_signer: Signer<'info>,
}

// === LEGACY-ONLY ===

#[cfg(not(feature = "per-enabled"))]
#[vrf]
#[derive(Accounts)]
pub struct RequestStartVrfLegacy<'info> {
    #[account(mut)] pub payer: Signer<'info>,
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    /// CHECK: Oracle queue
    #[account(mut)] pub oracle_queue: AccountInfo<'info>,
}

#[cfg(not(feature = "per-enabled"))]
#[derive(Accounts)]
pub struct ConsumeStartVrfLegacy<'info> {
    #[cfg_attr(not(feature = "mock-vrf"), account(address = ephemeral_vrf_sdk::consts::VRF_PROGRAM_IDENTITY))]
    pub vrf_program_identity: Signer<'info>,
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
}

#[cfg(not(feature = "per-enabled"))]
#[derive(Accounts)]
pub struct EndVotingLegacy<'info> {
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
}

// === PER-ONLY ===

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct InitPlayerSecrets<'info> {
    #[account(mut)] pub payer: Signer<'info>,
    pub game_match: Account<'info, GameMatch>,
    #[account(init, payer = payer, space = 8 + PlayerSecret::INIT_SPACE, seeds = [PLAYER_SECRET_SEED, &game_match.match_id.to_le_bytes(), game_match.players[0].wallet.as_ref()], bump)]
    pub player_secret_0: Account<'info, PlayerSecret>,
    #[account(init, payer = payer, space = 8 + PlayerSecret::INIT_SPACE, seeds = [PLAYER_SECRET_SEED, &game_match.match_id.to_le_bytes(), game_match.players[1].wallet.as_ref()], bump)]
    pub player_secret_1: Account<'info, PlayerSecret>,
    #[account(init, payer = payer, space = 8 + PlayerSecret::INIT_SPACE, seeds = [PLAYER_SECRET_SEED, &game_match.match_id.to_le_bytes(), game_match.players[2].wallet.as_ref()], bump)]
    pub player_secret_2: Account<'info, PlayerSecret>,
    #[account(init, payer = payer, space = 8 + PlayerSecret::INIT_SPACE, seeds = [PLAYER_SECRET_SEED, &game_match.match_id.to_le_bytes(), game_match.players[3].wallet.as_ref()], bump)]
    pub player_secret_3: Account<'info, PlayerSecret>,
    #[account(init, payer = payer, space = 8 + PlayerSecret::INIT_SPACE, seeds = [PLAYER_SECRET_SEED, &game_match.match_id.to_le_bytes(), game_match.players[4].wallet.as_ref()], bump)]
    pub player_secret_4: Account<'info, PlayerSecret>,
    pub system_program: Program<'info, System>,
}

#[cfg(feature = "per-enabled")]
#[delegate]
#[derive(Accounts)]
pub struct DelegatePlayerSecretCtx<'info> {
    #[account(mut)] pub payer: Signer<'info>,
    #[account(mut, del)] /// CHECK: PlayerSecret PDA
    pub player_secret: AccountInfo<'info>,
}

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct CreatePlayerPermissionCtx<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut)]
    pub player_secret: Account<'info, PlayerSecret>,
    /// CHECK: Group PDA created by Permission Program
    #[account(mut)]
    pub group: AccountInfo<'info>,
    /// CHECK: Permission PDA created by Permission Program
    #[account(mut)]
    pub permission: AccountInfo<'info>,
    /// CHECK: MagicBlock Permission Program
    #[account(address = MAGICBLOCK_PERMISSION_PROGRAM_ID)]
    pub permission_program: AccountInfo<'info>,
    pub system_program: Program<'info, System>,
}

#[cfg(feature = "per-enabled")]
#[vrf]
#[derive(Accounts)]
pub struct RequestStartVrfPer<'info> {
    #[account(mut)] pub payer: Signer<'info>,
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    /// CHECK: Oracle queue
    #[account(mut)] pub oracle_queue: AccountInfo<'info>,
    #[account(mut)] pub player_secret_0: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_1: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_2: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_3: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_4: Account<'info, PlayerSecret>,
}

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct ConsumeStartVrfPer<'info> {
    #[cfg_attr(not(feature = "mock-vrf"), account(address = ephemeral_vrf_sdk::consts::VRF_PROGRAM_IDENTITY))]
    pub vrf_program_identity: Signer<'info>,
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    #[account(mut)] pub player_secret_0: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_1: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_2: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_3: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_4: Account<'info, PlayerSecret>,
}

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct TaskAction<'info> {
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    pub session_signer: Signer<'info>,
    #[account(mut)] pub player_secret: Account<'info, PlayerSecret>,
}

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct CompleteTaskAction<'info> {
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    pub session_signer: Signer<'info>,
    #[account(mut)] pub player_secret: Account<'info, PlayerSecret>,
}

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct RugPullAction<'info> {
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    pub session_signer: Signer<'info>,
    pub attacker_secret: Account<'info, PlayerSecret>,
    pub target_secret: Account<'info, PlayerSecret>,
}

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct CastVoteAction<'info> {
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    pub session_signer: Signer<'info>,
    #[account(mut)] pub player_secret_0: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_1: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_2: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_3: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_4: Account<'info, PlayerSecret>,
}

#[cfg(feature = "per-enabled")]
#[derive(Accounts)]
pub struct EndVotingAction<'info> {
    #[account(mut)] pub game_match: Account<'info, GameMatch>,
    #[account(mut)] pub player_secret_0: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_1: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_2: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_3: Account<'info, PlayerSecret>,
    #[account(mut)] pub player_secret_4: Account<'info, PlayerSecret>,
}
