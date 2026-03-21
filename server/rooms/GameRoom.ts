import { Room, Client } from "colyseus";
import { GameState, Player, Task } from "./schema/GameState";

const COLORS = ["#14F195", "#FF2D78", "#00D4FF", "#FF9900", "#9932CC"];
const TASKS = [
  { name: "Swap SOL for USDC on Jupiter", room: "DeFi Room", color: "#14F195" },
  { name: "Add Liquidity to the Pool on Orca", room: "DeFi Room", color: "#14F195" },
  { name: "Lend SOL on Kamino", room: "DeFi Room", color: "#14F195" },
  { name: "Mint a Collection on Metaplex", room: "NFT Gallery", color: "#FF9900" },
  { name: "List an NFT on Tensor", room: "NFT Gallery", color: "#FF9900" },
  { name: "Place a Bid on Magic Eden", room: "NFT Gallery", color: "#FF9900" },
  { name: "Stake SOL on Jito", room: "Staking Vault", color: "#9932CC" },
  { name: "Unstake mSOL on Marinade", room: "Staking Vault", color: "#9932CC" },
  { name: "Deposit into a Sanctum Pool", room: "Staking Vault", color: "#9932CC" },
  { name: "Mine Resources on Star Atlas", room: "Arcade", color: "#FFD700" },
  { name: "Speedrun a Boss on Aurory", room: "Arcade", color: "#FFD700" },
  { name: "Launch a Game on the PSG1", room: "Arcade", color: "#FFD700" },
  { name: "Delegate Program to the Ephemeral Rollup", room: "Rollup Engine", color: "#888888" },
  { name: "Validate Blocks on the ER", room: "Rollup Engine", color: "#888888" },
  { name: "Produce a VRF Number on the ER", room: "Rollup Engine", color: "#888888" },
  { name: "Launch a Token on Pump.fun", room: "Memecoin Lab", color: "#FF2D78" },
  { name: "Run a Chart Analysis on DEXScreener", room: "Memecoin Lab", color: "#FF2D78" },
  { name: "Post Alpha on X", room: "Memecoin Lab", color: "#FF2D78" },
];

const ROOM_DATA: Record<string, { x: number; z: number; hw: number; hd: number }> = {
  "DeFi Room": { x: -31.9, z: 0, hw: 7, hd: 7 },
  "NFT Gallery": { x: 31.9, z: 0, hw: 7, hd: 7 },
  "Staking Vault": { x: -31.9, z: 22.7, hw: 5.25, hd: 5.25 },
  "Arcade": { x: 0, z: 22.7, hw: 7, hd: 7 },
  "Rollup Engine": { x: -16.8, z: 28.9, hw: 5.25, hd: 5.25 },
  "Memecoin Lab": { x: 31.9, z: 22.7, hw: 5.25, hd: 5.25 },
};

export class GameRoom extends Room<GameState> {
  maxClients = 5;
  availableColors = [...COLORS];
  meetingTimeout: NodeJS.Timeout | null = null;
  meetingStartTime: number = 0;
  lastRugTime: number = 0;

  // Position alive players around the meeting table
  seatPlayersAroundTable() {
    // Seats: left, right, top-left, top-right, bottom
    const seats = [
      { x: -3.5, z: 0, facing: Math.PI / 2 },     // left, facing right
      { x: 3.5, z: 0, facing: -Math.PI / 2 },     // right, facing left
      { x: -1.5, z: -3.5, facing: 0 },             // top-left, facing down
      { x: 1.5, z: -3.5, facing: 0 },              // top-right, facing down
      { x: 0, z: 3.5, facing: Math.PI },           // bottom, facing up
    ];
    let seatIndex = 0;
    this.state.players.forEach(player => {
      if (player.isAlive && seatIndex < seats.length) {
        player.x = seats[seatIndex].x;
        player.z = seats[seatIndex].z;
        player.facing = seats[seatIndex].facing;
        seatIndex++;
      }
    });
  }

  onCreate(options: any) {
    this.setState(new GameState());

    this.onMessage("move", (client, data) => {
      if (this.state.phase !== "playing") return;
      const player = this.state.players.get(client.sessionId);
      if (player && player.isAlive) {
        player.x = data.x;
        player.z = data.z;
        player.isMoving = true;
      }
    });

    this.onMessage("isMoving", (client, isMoving) => {
      const player = this.state.players.get(client.sessionId);
      if (player) {
        player.isMoving = !!isMoving;
      }
    });

    this.onMessage("completeTask", (client, taskId) => {
      if (this.state.phase !== "playing") return;
      const player = this.state.players.get(client.sessionId);
      if (!player || !player.isAlive) return;

      const task = player.tasks.find((t) => t.id === taskId);
      if (task && !task.completed) {
        task.completed = true;
        this.checkWinConditions();
      }
    });

    this.onMessage("rug", (client, targetId) => {
      if (this.state.phase !== "playing") return;
      const player = this.state.players.get(client.sessionId);
      if (!player || !player.isAlive || player.role !== "scammer") return;

      // 30 second cooldown
      const now = Date.now();
      if (now - this.lastRugTime < 30000) return;

      const target = this.state.players.get(targetId);
      if (target && target.isAlive && target.role !== "scammer") {
        const dx = player.x - target.x;
        const dz = player.z - target.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist < 3) {
          target.isAlive = false;
          this.lastRugTime = now;
          this.checkWinConditions();
        }
      }
    });

    this.onMessage("report", (client, deadPlayerId) => {
      if (this.state.phase !== "playing") return;
      const player = this.state.players.get(client.sessionId);
      if (!player || !player.isAlive) return;

      const deadPlayer = this.state.players.get(deadPlayerId);
      if (deadPlayer && !deadPlayer.isAlive) {
        this.broadcast("bodyReported", deadPlayerId);
        this.startMeeting(`Body reported by ${player.name}`);
      }
    });

    this.onMessage("emergency", (client) => {
      if (this.state.phase !== "playing") return;
      const player = this.state.players.get(client.sessionId);
      if (!player || !player.isAlive || player.hasCalledEmergency) return;

      // Check if in Meeting Room (center room, roughly x: -11 to 11, z: -11 to 11)
      if (player.x >= -11 && player.x <= 11 && player.z >= -11 && player.z <= 11) {
        player.hasCalledEmergency = true;
        this.startMeeting(`Emergency meeting called by ${player.name}`);
      }
    });

    this.onMessage("vote", (client, targetId) => {
      if (this.state.phase !== "voting") return;
      const player = this.state.players.get(client.sessionId);
      if (!player || !player.isAlive || player.hasVoted) return;

      player.hasVoted = true;
      player.votedFor = targetId; // can be "skip" or player ID

      this.checkVotingComplete();
    });

    this.onMessage("chat", (client, message) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      
      // Only broadcast chat if in lobby or meeting, or if dead (dead chat)
      if (this.state.phase === "lobby" || this.state.phase === "meeting" || this.state.phase === "voting") {
        this.broadcast("chat", { sender: player.name, color: player.color, message, isDead: !player.isAlive });
      } else if (!player.isAlive) {
        // Dead chat
        this.clients.forEach(c => {
          const p = this.state.players.get(c.sessionId);
          if (p && !p.isAlive) {
            c.send("chat", { sender: player.name, color: player.color, message, isDead: true });
          }
        });
      }
    });
  }

  onJoin(client: Client, options: any) {
    if (this.state.phase !== "lobby") {
      throw new Error("Game already started");
    }

    const color = this.availableColors.pop() || "#FFFFFF";
    const player = new Player();
    player.id = client.sessionId;
    player.name = options?.name || `Fren ${this.clients.length}`;
    player.color = color;
    player.x = (Math.random() - 0.5) * 4;
    player.z = (Math.random() - 0.5) * 4;
    this.state.players.set(client.sessionId, player);

    if (this.clients.length === this.maxClients) {
      this.startGame();
    }
  }

  onLeave(client: Client, consented: boolean) {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      this.availableColors.push(player.color);
      if (this.state.phase === "lobby") {
        this.state.players.delete(client.sessionId);
      } else {
        player.isAlive = false;
        this.checkWinConditions();
      }
    }
  }

  startGame() {
    this.state.phase = "playing";
    
    // Assign roles
    const playerIds = Array.from(this.state.players.keys());
    const scammerId = playerIds[Math.floor(Math.random() * playerIds.length)];
    
    this.state.players.forEach((player, id) => {
      player.role = id === scammerId ? "scammer" : "fren";
      player.isAlive = true;
      player.hasVoted = false;
      player.votedFor = "";

      // Assign tasks to each player
      player.tasks.clear();
      const playerTasks: any[] = [];
      const roomsUsedCount: Record<string, number> = {};

      // Shuffle tasks
      const shuffled = [...TASKS].sort(() => Math.random() - 0.5);
      
      for (const t of shuffled) {
        if (playerTasks.length >= 4) break;
        
        const count = roomsUsedCount[t.room] || 0;
        if (count < 2) {
          playerTasks.push(t);
          roomsUsedCount[t.room] = count + 1;
        }
      }

      // If we couldn't find 4 tasks with the room constraint (unlikely), 
      // just take the first 4 available names
      if (playerTasks.length < 4) {
        for (const t of shuffled) {
          if (playerTasks.length >= 4) break;
          if (!playerTasks.find(pt => pt.name === t.name)) {
            playerTasks.push(t);
          }
        }
      }

      const playerCornersUsed: Record<string, number[]> = {};

      playerTasks.forEach((t, index) => {
        const task = new Task();
        task.id = `t-${player.id}-${index}`;
        task.name = t.name;
        task.room = t.room;
        task.color = t.color;
        task.completed = false;

        // Assign corner
        const room = ROOM_DATA[t.room];
        if (room) {
          if (!playerCornersUsed[t.room]) playerCornersUsed[t.room] = [];
          
          let cornerIndex;
          do {
            cornerIndex = Math.floor(Math.random() * 4);
          } while (playerCornersUsed[t.room].includes(cornerIndex));
          
          playerCornersUsed[t.room].push(cornerIndex);

          const offsetX = cornerIndex % 2 === 0 ? -1 : 1;
          const offsetZ = cornerIndex < 2 ? -1 : 1;
          
          task.x = room.x + offsetX * (room.hw - 1.5);
          task.z = room.z + offsetZ * (room.hd - 1.5);
        }

        player.tasks.push(task);
      });
    });

    this.seatPlayersAroundTable();

    // Send roles privately
    this.clients.forEach(client => {
      const p = this.state.players.get(client.sessionId);
      if (p) {
        client.send("role", p.role);
      }
    });
  }

  startMeeting(reason: string) {
    this.state.phase = "meeting";
    this.state.meetingReason = reason;
    this.state.meetingTimer = 60;
    this.meetingStartTime = Date.now();
    
    // Reset votes and seat around table
    this.state.players.forEach(player => {
      player.hasVoted = false;
      player.votedFor = "";
      if (player.isAlive) {
        player.isMoving = false;
      }
    });

    this.seatPlayersAroundTable();

    // Start voting immediately
    this.state.phase = "voting";
    this.meetingTimeout = setInterval(() => {
      this.state.meetingTimer--;
      if (this.state.meetingTimer <= 0) {
        this.endVoting();
      }
    }, 1000);
  }

  checkVotingComplete() {
    let allVoted = true;
    this.state.players.forEach(player => {
      if (player.isAlive && !player.hasVoted) {
        allVoted = false;
      }
    });

    if (allVoted) {
      this.endVoting();
    }
  }

  endVoting() {
    if (this.meetingTimeout) {
      clearInterval(this.meetingTimeout);
      this.meetingTimeout = null;
    }

    const votes: Record<string, number> = {};
    this.state.players.forEach(player => {
      if (player.isAlive && player.hasVoted && player.votedFor !== "skip") {
        votes[player.votedFor] = (votes[player.votedFor] || 0) + 1;
      }
    });

    let maxVotes = 0;
    let ejectedId = "";
    let tie = false;

    for (const [id, count] of Object.entries(votes)) {
      if (count > maxVotes) {
        maxVotes = count;
        ejectedId = id;
        tie = false;
      } else if (count === maxVotes) {
        tie = true;
      }
    }

    // Majority needed: 5 alive→3, 4 alive→3, 3 alive→2
    let aliveCount = 0;
    this.state.players.forEach(p => { if (p.isAlive) aliveCount++; });
    const majorityNeeded = aliveCount <= 3 ? 2 : 3;

    const hasMajority = !tie && ejectedId && maxVotes >= majorityNeeded;
    this.state.ejectedPlayerId = hasMajority ? ejectedId : "";

    if (hasMajority) {
      const ejectedPlayer = this.state.players.get(ejectedId);
      if (ejectedPlayer) {
        ejectedPlayer.isAlive = false;
      }
    }

    // Broadcast vote results
    const voteResults: Record<string, string> = {};
    this.state.players.forEach(p => {
      if (p.isAlive && p.hasVoted) {
        voteResults[p.id] = p.votedFor;
      }
    });
    this.broadcast("voteResults", voteResults);

    // Broadcast ejection result
    if (hasMajority) {
      const ep = this.state.players.get(ejectedId);
      if (ep) {
        // Find player index for character model
        const playerIds = Array.from(this.state.players.keys());
        const playerIndex = playerIds.indexOf(ejectedId);
        this.broadcast("ejectionResult", {
          id: ejectedId,
          name: ep.name,
          color: ep.color,
          wasScammer: ep.role === "scammer",
          playerIndex,
        });
      }
    } else {
      this.broadcast("ejectionResult", { name: null, color: null, wasScammer: false, playerIndex: 0 });
    }

    setTimeout(() => {
      if (!this.checkWinConditions()) {
        this.seatPlayersAroundTable();
        this.state.phase = "playing";
        this.state.ejectedPlayerId = "";
      }
    }, 5000);
  }

  checkWinConditions(): boolean {
    if (this.state.phase === "ended") return true;

    let aliveFrens = 0;
    let aliveScammers = 0;

    this.state.players.forEach(player => {
      if (player.isAlive) {
        if (player.role === "scammer") aliveScammers++;
        else aliveFrens++;
      }
    });

    if (aliveScammers === 0) {
      this.state.phase = "ended";
      this.state.winner = "frens";
      return true;
    }

    if (aliveScammers >= aliveFrens) {
      this.state.phase = "ended";
      this.state.winner = "scammer";
      return true;
    }

    // All frens must complete their tasks
    let totalFrenTasks = 0;
    let completedFrenTasks = 0;

    this.state.players.forEach(player => {
      if (player.role === "fren") {
        totalFrenTasks += player.tasks.length;
        completedFrenTasks += player.tasks.filter(t => t.completed).length;
      }
    });

    if (totalFrenTasks > 0 && completedFrenTasks === totalFrenTasks) {
      this.state.phase = "ended";
      this.state.winner = "frens";
      return true;
    }

    return false;
  }

  onDispose() {
    if (this.meetingTimeout) {
      clearInterval(this.meetingTimeout);
    }
  }
}
