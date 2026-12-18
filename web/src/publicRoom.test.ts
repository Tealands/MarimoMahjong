import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { Lobby } from "../../server/src/lobby";
import PublicRoomItem from "./PublicRoomItem";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";
import { ROOM_PASSWORD_MAX_LENGTH } from "./privateRoom";

const password = "test-password";

describe("public room passwords", () => {
  it.each([[true, false], [true, true], [false, true], [false, false]])(
    "enforces player=%s and spectator=%s independently",
    (playerPasswordRequired, spectatorPasswordRequired) => {
      const lobby = new Lobby();
      for (const id of ["host", "guest", "watcher", "late"]) lobby.register(id, id);
      const options = { password: playerPasswordRequired || spectatorPasswordRequired ? password : "", playerPasswordRequired, spectatorPasswordRequired };
      expect(lobby.create("host", "room", "Room", M_LEAGUE_DEFAULTS, "combo", 2, undefined, undefined, options)).toBeUndefined();
      const publicRoom = lobby.snapshotFor("guest")[0];
      expect(publicRoom.publicAccess).toEqual({ playerPasswordRequired, spectatorPasswordRequired });
      expect(JSON.stringify(publicRoom)).not.toContain(password);
      if (playerPasswordRequired) {
        expect(lobby.join("guest", "room", "player")).toContain("パスワード");
        expect(lobby.join("guest", "room", "player", "wrong")).toContain("パスワード");
      }
      expect(lobby.join("guest", "room", "player", playerPasswordRequired ? password : undefined)).toBeUndefined();
      if (spectatorPasswordRequired) expect(lobby.join("watcher", "room", "spectator", "wrong")).toContain("パスワード");
      expect(lobby.join("watcher", "room", "spectator", spectatorPasswordRequired ? password : undefined)).toBeUndefined();
      expect(lobby.start("host")).toBeUndefined();
      if (spectatorPasswordRequired) expect(lobby.join("late", "room", "spectator")).toContain("パスワード");
      expect(lobby.join("late", "room", "spectator", spectatorPasswordRequired ? password : undefined)).toBeUndefined();
    },
  );

  it("validates public settings and preserves legacy passwordless rooms", () => {
    const lobby = new Lobby();
    lobby.register("host", "host");
    lobby.register("guest", "guest");
    for (const options of [null, {}, { password: "", playerPasswordRequired: true, spectatorPasswordRequired: false },
      { password: "x".repeat(ROOM_PASSWORD_MAX_LENGTH + 1), playerPasswordRequired: true, spectatorPasswordRequired: false },
      { password, playerPasswordRequired: "true", spectatorPasswordRequired: false }]) {
      expect(lobby.create("host", "room", "Room", M_LEAGUE_DEFAULTS, "combo", 2, undefined, undefined, options)).toBeDefined();
    }
    expect(lobby.create("host", "room", "Room", M_LEAGUE_DEFAULTS, "combo", 2, undefined)).toBeUndefined();
    expect(lobby.join("guest", "room", "player")).toBeUndefined();
  });

  it("shows which roles need a password and allows passwordless spectators", () => {
    const room = {
      id: "room", name: "Room", hostId: "host", players: [{ id: "host", name: "Host" }],
      spectators: [], settings: M_LEAGUE_DEFAULTS, mode: "combo" as const, capacity: 2,
      publicAccess: { playerPasswordRequired: true, spectatorPasswordRequired: false },
    };
    const onJoin = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => { renderer = create(createElement(PublicRoomItem, { room, onJoin })); });
    const buttons = renderer.root.findAllByType("button");
    expect(buttons[0].props.disabled).toBe(true);
    expect(buttons[1].props.disabled).toBe(false);
    act(() => { buttons[1].props.onClick(); });
    expect(onJoin).toHaveBeenLastCalledWith("room", "spectator", undefined);
    act(() => { renderer.root.findByType("input").props.onChange({ target: { value: password } }); });
    expect(buttons[0].props.disabled).toBe(false);
    act(() => { buttons[0].props.onClick(); });
    expect(onJoin).toHaveBeenLastCalledWith("room", "player", password);
    act(() => { renderer.root.findByType("input").props.onChange({ target: { value: "" } }); });
    const spectatorProtected = { ...room, publicAccess: { playerPasswordRequired: false, spectatorPasswordRequired: true } };
    act(() => { renderer.update(createElement(PublicRoomItem, { room: spectatorProtected, onJoin })); });
    expect(buttons[0].props.disabled).toBe(false);
    expect(buttons[1].props.disabled).toBe(true);
    act(() => { renderer.root.findByType("input").props.onChange({ target: { value: password } }); });
    act(() => { buttons[1].props.onClick(); });
    expect(onJoin).toHaveBeenLastCalledWith("room", "spectator", password);
    act(() => { renderer.unmount(); });
  });
});
