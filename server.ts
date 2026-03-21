import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { createServer } from "http";
import express from "express";
import next from "next";
import { GameRoom } from "./server/rooms/GameRoom";

const dev = process.env.NODE_ENV !== "production";
const hostname = "localhost";
const port = parseInt(process.env.PORT || "3000", 10);

console.log(`> Starting server in ${dev ? "development" : "production"} mode (NODE_ENV=${process.env.NODE_ENV})`);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const nextUpgrade = app.getUpgradeHandler();
  const expressApp = express();
  expressApp.use(express.json());

  const server = createServer(expressApp);

  const gameServer = new Server({
    transport: new WebSocketTransport({ server }),
  });

  gameServer.define("game", GameRoom);

  const wss = (gameServer.transport as any).wss;

  // Remove the automatic ws upgrade listener so we can route upgrades ourselves
  server.removeAllListeners("upgrade");

  // Route WebSocket upgrades: Colyseus gets game connections, Next.js gets HMR
  server.on("upgrade", (req, socket, head) => {
    const url = req.url || "";
    if (url.includes("sessionId=")) {
      // Colyseus game connection
      wss.handleUpgrade(req, socket, head, (ws: any) => {
        wss.emit("connection", ws, req);
      });
    } else {
      // Next.js HMR / dev WebSocket
      nextUpgrade(req, socket, head);
    }
  });

  // Next.js request handling
  expressApp.all(/.*/, (req, res) => {
    console.log("Express handling:", req.method, req.url);
    return handle(req, res);
  });

  gameServer.listen(port).then(() => {
    console.log(`> Ready on http://${hostname}:${port}`);
  });
});
