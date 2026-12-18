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

it("filters private room broadcasts, checks passwords, and restores private membership", () => {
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
  const watcher = connect({ name: "Watcher" });
  const outsider = connect({ name: "Outsider" });
  const password = "test-password";
  host.receive({ type: "create", name: "Secret Room", settings: M_LEAGUE_DEFAULTS, mode: "combo", capacity: 2, privateRoom: { password, spectatorPasswordRequired: true } });
  const room = host.last("rooms").rooms[0];
  const inviteCode = room.privateRoom.inviteCode;
  expect(outsider.last("rooms").rooms).toEqual([]);
  guest.receive({ type: "join", roomId: room.id, role: "player" });
  expect(guest.last("error").reason).toContain("パスワード");
  guest.receive({ type: "joinPrivate", inviteCode, password, role: "player" });
  expect(guest.last("rooms").rooms[0].id).toBe(room.id);
  host.receive({ type: "start" });
  watcher.receive({ type: "joinPrivate", inviteCode, password: "wrong", role: "spectator" });
  expect(watcher.last("game").game).toBeNull();
  expect(watcher.last("rooms").rooms).toEqual([]);
  watcher.receive({ type: "joinPrivate", inviteCode, password, role: "spectator" });
  expect(watcher.last("game").game).not.toBeNull();
  expect(outsider.last("rooms").rooms).toEqual([]);
  for (const socket of [host, guest, watcher, outsider]) expect(JSON.stringify(socket.sent)).not.toContain(password);
  const token = guest.last("registered").token;
  guest.dispatchEvent(new Event("close"));
  const restored = connect({ token });
  expect(restored.last("rooms").rooms[0].id).toBe(room.id);
  expect(restored.last("game").game).not.toBeNull();
  restored.receive({ type: "leave" });
  expect(restored.last("rooms").rooms).toEqual([]);
  expect(outsider.last("rooms").rooms).toEqual([]);
});

it("advertises public password requirements without exposing passwords and enforces them on join", () => {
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
  const watcher = connect("Watcher");
  const password = "test-password";
  host.receive({ type: "create", name: "Public", settings: M_LEAGUE_DEFAULTS, mode: "combo", capacity: 2,
    publicAccess: { password, playerPasswordRequired: true, spectatorPasswordRequired: false } });
  const room = guest.last("rooms").rooms[0];
  expect(room.publicAccess).toEqual({ playerPasswordRequired: true, spectatorPasswordRequired: false });
  expect(JSON.stringify(guest.sent)).not.toContain(password);
  guest.receive({ type: "join", roomId: room.id, role: "player", password: "wrong" });
  expect(guest.last("error").reason).toContain("パスワード");
  watcher.receive({ type: "join", roomId: room.id, role: "spectator" });
  expect(watcher.last("rooms").rooms[0].spectators).toHaveLength(1);
  guest.receive({ type: "join", roomId: room.id, role: "player", password });
  host.receive({ type: "start" });
  expect(guest.last("game").game).not.toBeNull();
  expect(watcher.last("game").game).not.toBeNull();
  for (const socket of [host, guest, watcher]) expect(JSON.stringify(socket.sent)).not.toContain(password);
});
