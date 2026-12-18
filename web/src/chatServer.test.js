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
  constructor() { this[0] = this[1] = new FakeSocket(); }
}
class FakeResponse {
  constructor(_body, options) { this.webSocket = options.webSocket; }
}
afterEach(() => vi.unstubAllGlobals());

it("sends history only to authorized room members and restores it on reconnect", () => {
  vi.stubGlobal("WebSocket", { OPEN: 1 });
  vi.stubGlobal("WebSocketPair", FakePair);
  vi.stubGlobal("Response", FakeResponse);
  const server = new LobbyServer();
  const connect = (register) => {
    const socket = server.fetch(new Request("https://example.test", { headers: { Upgrade: "websocket" } })).webSocket;
    socket.receive({ type: "register", ...register });
    return socket;
  };
  const host = connect({ name: "Host" });
  const guest = connect({ name: "Guest" });
  const spectator = connect({ name: "Watcher" });
  const outsider = connect({ name: "Outsider" });
  host.receive({ type: "create", name: "Room", settings: { ...M_LEAGUE_DEFAULTS, spectatorChat: "none" }, mode: "combo", capacity: 2 });
  const roomId = host.last("rooms").rooms[0].id;
  outsider.receive({ type: "create", name: "Other", settings: M_LEAGUE_DEFAULTS, mode: "combo", capacity: 2 });
  guest.receive({ type: "join", roomId });
  spectator.receive({ type: "join", roomId, role: "spectator" });
  host.receive({ type: "start" });
  const gameCount = host.sent.filter((message) => message.type === "game").length;
  host.receive({ type: "chat", text: "hello", name: "forged", role: "spectator" });
  expect(host.last("chat").chat.messages[0]).toMatchObject({ name: "Host", role: "player", text: "hello" });
  expect(guest.last("chat").chat.messages[0].text).toBe("hello");
  expect(spectator.last("chat").chat).toBeNull();
  expect(outsider.last("chat").chat).toBeNull();
  expect(host.sent.filter((message) => message.type === "game")).toHaveLength(gameCount);
  spectator.receive({ type: "chat", text: "forbidden" });
  expect(spectator.last("error").reason).toContain("権限");
  const token = guest.last("registered").token;
  guest.dispatchEvent(new Event("close"));
  host.receive({ type: "chat", text: "while away" });
  const reconnected = connect({ token });
  expect(reconnected.last("chat").chat.messages.map((message) => message.text)).toEqual(["hello", "while away"]);
});

it("allows a late view-only spectator to read history but not send", () => {
  vi.stubGlobal("WebSocket", { OPEN: 1 });
  vi.stubGlobal("WebSocketPair", FakePair);
  vi.stubGlobal("Response", FakeResponse);
  const server = new LobbyServer();
  const connect = (name) => {
    const socket = server.fetch(new Request("https://example.test", { headers: { Upgrade: "websocket" } })).webSocket;
    socket.receive({ type: "register", name });
    return socket;
  };
  const host = connect("Host");
  const guest = connect("Guest");
  host.receive({ type: "create", name: "Room", settings: { ...M_LEAGUE_DEFAULTS, spectatorChat: "view" }, mode: "combo", capacity: 2 });
  const roomId = host.last("rooms").rooms[0].id;
  guest.receive({ type: "join", roomId });
  host.receive({ type: "start" });
  host.receive({ type: "chat", text: "earlier" });
  const spectator = connect("Late");
  spectator.receive({ type: "join", roomId, role: "spectator" });
  expect(spectator.last("chat").chat.messages.map((message) => message.text)).toEqual(["earlier"]);
  spectator.receive({ type: "chat", text: "no" });
  expect(spectator.last("error").reason).toContain("権限");
  expect(host.last("chat").chat.messages).toHaveLength(1);
});
