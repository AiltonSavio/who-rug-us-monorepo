const Colyseus = require("colyseus.js");
const client = new Colyseus.Client("ws://localhost:3000");
client.joinOrCreate("game", { name: "TestPlayer" }).then(room => {
  console.log("Joined successfully!");
  room.leave();
  process.exit(0);
}).catch(e => {
  console.error("Join error", e);
  console.error("Error response:", e.response);
  process.exit(1);
});
