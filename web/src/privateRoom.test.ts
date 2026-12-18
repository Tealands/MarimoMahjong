import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Lobby } from "../../server/src/lobby";
import ComboScreen from "./ComboScreen";
import StackScreen from "./StackScreen";
import WaitingScreen from "./WaitingScreen";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";
import { ROOM_PASSWORD_MAX_LENGTH } from "./privateRoom";

const password = "test-password";

function setup(spectatorPasswordRequired = true, mode: "combo" | "stack" = "combo") {
  const lobby = new Lobby();
  for (const id of ["host", "guest", "watcher", "outsider"]) lobby.register(id, id);
  expect(lobby.create("host", "room", "Room", M_LEAGUE_DEFAULTS, mode, mode === "combo" ? 2 : 3, undefined, { password, spectatorPasswordRequired })).toBeUndefined();
  return lobby;
}

describe("private rooms", () => {
  it("hides private rooms and their credentials from non-members and authenticates all entry paths", () => {
    const lobby = setup();
    const room = lobby.snapshotFor("host")[0];
    const code = room.privateRoom!.inviteCode;
    expect(code).toMatch(/^[0-9A-F]{20}$/);
    expect(lobby.snapshotFor("outsider")).toEqual([]);
    expect(JSON.stringify(lobby.snapshot())).not.toContain(password);
    expect(lobby.join("guest", "room", "player")).toBeDefined();
    expect(lobby.joinPrivate("guest", code, "wrong", "player")).toBeDefined();
    expect(lobby.joinPrivate("guest", "BAD", password, "player")).toBeDefined();
    expect(lobby.snapshotFor("guest")).toEqual([]);
    expect(lobby.joinPrivate("guest", ` ${code.toLowerCase()} `, password, "player")).toBeUndefined();
    expect(lobby.snapshotFor("guest")[0].id).toBe("room");
    expect(lobby.join("watcher", "room", "spectator")).toBeDefined();
    expect(lobby.joinPrivate("watcher", code, password, "spectator")).toBeUndefined();
    expect(lobby.start("host")).toBeUndefined();
    lobby.leave("watcher");
    expect(lobby.snapshotFor("watcher")).toEqual([]);
    expect(lobby.joinPrivate("watcher", code, password, "spectator")).toBeUndefined();
    lobby.leave("guest");
    expect(lobby.snapshotFor("guest")).toEqual([]);
    lobby.leave("host");
    expect(lobby.joinPrivate("outsider", code, password, "player")).toBeDefined();
  });

  it("permits passwordless spectators only when explicitly configured", () => {
    const lobby = setup(false);
    const code = lobby.snapshotFor("host")[0].privateRoom!.inviteCode;
    expect(lobby.joinPrivate("guest", code, "", "player")).toBeDefined();
    expect(lobby.joinPrivate("watcher", code, "", "spectator")).toBeUndefined();
    expect(lobby.joinPrivate("guest", code, password, "player")).toBeUndefined();
    expect(lobby.start("host")).toBeUndefined();
    expect(lobby.joinPrivate("outsider", code, undefined, "spectator")).toBeUndefined();
  });

  it("validates private settings and issues distinct codes for identically named rooms", () => {
    const lobby = new Lobby();
    lobby.register("host", "host");
    lobby.register("other", "other");
    for (const privacy of [null, {}, { password: "", spectatorPasswordRequired: true },
      { password: " ".repeat(4), spectatorPasswordRequired: true },
      { password: "x".repeat(ROOM_PASSWORD_MAX_LENGTH + 1), spectatorPasswordRequired: true },
      { password, spectatorPasswordRequired: "false" }]) {
      expect(lobby.create("host", "room", "Room", M_LEAGUE_DEFAULTS, "combo", 2, undefined, privacy)).toBeDefined();
    }
    expect(lobby.snapshot()).toEqual([]);
    expect(lobby.create("host", "room", "Room", M_LEAGUE_DEFAULTS, "combo", 2, undefined, { password, spectatorPasswordRequired: true })).toBeUndefined();
    expect(lobby.create("other", "other-room", "Room", M_LEAGUE_DEFAULTS, "combo", 2, undefined, { password, spectatorPasswordRequired: true })).toBeUndefined();
    expect(lobby.snapshot()[0].privateRoom!.inviteCode).not.toBe(lobby.snapshot()[1].privateRoom!.inviteCode);
    expect(lobby.snapshotFor("host").map((room) => room.id)).toEqual(["room"]);
  });

  it("shows the invitation code in the waiting room, game, and stacking screen", () => {
    const lobby = setup();
    const room = lobby.snapshot()[0];
    const common = { room, player: room.players[0], error: "", onBack: vi.fn(), onStart: vi.fn(), onAddBot: vi.fn(), onRemoveBot: vi.fn() };
    expect(renderToStaticMarkup(createElement(WaitingScreen, common))).toContain(room.privateRoom!.inviteCode);
    lobby.joinPrivate("guest", room.privateRoom!.inviteCode, password, "player");
    lobby.start("host");
    const gameHtml = renderToStaticMarkup(createElement(ComboScreen, {
      room, player: room.players[0], game: lobby.gameView("host")!, connected: true, error: "",
      onDiscard: vi.fn(), onCall: vi.fn(), onKan: vi.fn(), onKita: vi.fn(), onTsumo: vi.fn(),
      onAbortNineTerminals: vi.fn(), onLeave: vi.fn(), onEnd: vi.fn(),
    }));
    expect(gameHtml).toContain(room.privateRoom!.inviteCode);
    const stacking = setup(false, "stack");
    const stackRoom = stacking.snapshot()[0];
    stacking.joinPrivate("guest", stackRoom.privateRoom!.inviteCode, password, "player");
    stacking.register("third", "third");
    stacking.joinPrivate("third", stackRoom.privateRoom!.inviteCode, password, "player");
    stacking.start("host");
    const stackHtml = renderToStaticMarkup(createElement(StackScreen, {
      room: stackRoom, player: stackRoom.players[0], stack: stacking.stackView("host")!, connected: true, error: "",
      onSwap: vi.fn(), onConfirm: vi.fn(), onTick: vi.fn(), onLeave: vi.fn(), onEnd: vi.fn(),
    }));
    expect(stackHtml).toContain(stackRoom.privateRoom!.inviteCode);
  });
});
