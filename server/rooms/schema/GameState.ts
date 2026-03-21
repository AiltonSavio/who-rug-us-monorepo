import { Schema, type, MapSchema, ArraySchema } from "@colyseus/schema";

export class Task extends Schema {
  @type("string") id: string = "";
  @type("string") name: string = "";
  @type("string") room: string = "";
  @type("boolean") completed: boolean = false;
  @type("number") x: number = 0;
  @type("number") z: number = 0;
  @type("string") color: string = "";
}

export class Player extends Schema {
  @type("string") id: string = "";
  @type("string") name: string = "";
  @type("string") color: string = "";
  @type("string") role: string = "fren"; // "fren" or "scammer"
  @type("boolean") isAlive: boolean = true;
  @type("number") x: number = 0;
  @type("number") z: number = 0;
  @type("number") facing: number = 0;
  @type("boolean") isMoving: boolean = false;
  @type("boolean") hasVoted: boolean = false;
  @type("boolean") hasCalledEmergency: boolean = false;
  @type("string") votedFor: string = "";
  @type([Task]) tasks = new ArraySchema<Task>();
}

export class GameState extends Schema {
  @type("string") phase: string = "lobby"; // lobby, playing, meeting, voting, ended
  @type({ map: Player }) players = new MapSchema<Player>();
  @type("number") meetingTimer: number = 0;
  @type("string") meetingReason: string = "";
  @type("string") winner: string = "";
  @type("string") ejectedPlayerId: string = "";
}
