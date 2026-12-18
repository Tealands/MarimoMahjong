import { afterEach, expect, it, vi } from "vitest";
import { LobbyServer } from "../../server/src/index";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";

class FakeSocket extends EventTarget {
  readyState = 1;
  sent = [];
  accept() {}
  send(message) { this.sent.push(JSON.parse(message)); }
  receive(message) { this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) })); }
  last(type) { return this.sent.filter((message) => message.type === type).at(-1); }
}

class FakePair {
  constructor() {
    this[0] = this[1] = new FakeSocket();
  }
}

class FakeResponse {
  constructor(_body, options) { this.webSocket = options.webSocket; }
}

afterEach(() => vi.unstubAllGlobals());

it("joins and switches spectator views over the socket without exposing hands to players", () => {
  vi.stubGlobal("WebSocket", { OPEN: 1 });
  vi.stubGlobal("WebSocketPair", FakePair);
  vi.stubGlobal("Response", FakeResponse);
  const server = new LobbyServer();
  const connect = (name) => {
    const socket = server.fetch(new Request("https://example.test", { headers: { Upgrade: "websocket" } })).webSocket;
    socket.receive({ type: "register", name });
    expect(socket.last("registered")).toBeDefined();
    return socket;
  };
  const players = ["A", "B", "C", "D"].map(connect);
  const spectator = connect("Watcher");
  players[0].receive({ type: "create", name: "Room", settings: M_LEAGUE_DEFAULTS, mode: "four", capacity: 4 });
  const roomId = players[0].last("rooms").rooms[0].id;
  players.slice(1).forEach((socket) => socket.receive({ type: "join", roomId }));
  spectator.receive({ type: "join", roomId, role: "spectator" });
  players[0].receive({ type: "start" });
  spectator.receive({ type: "spectatorPerspective", perspective: "all" });
  const view = spectator.last("game").game;
  expect(view.spectatorPerspective).toBe("all");
  expect(view.seats.every((seat) => seat.hand !== null)).toBe(true);
  expect(players[0].last("game").game.seats.slice(1).every((seat) => seat.hand === null)).toBe(true);
  spectator.receive({ type: "discard", index: 0, revision: view.revision });
  expect(spectator.last("error").reason).toContain("観客");
  spectator.receive({ type: "leave" });
  expect(players[0].last("game").game).not.toBeNull();
  expect(players[0].last("rooms").rooms[0].spectators).toEqual([]);
});
