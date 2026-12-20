import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Lobby, type Room } from "../../server/src/lobby";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";
import WaitingScreen from "./WaitingScreen";
import App from "./App";
import { modeForCapacity } from "./modes";
import { resumeKeyForWindow } from "./useLobby";

describe("debug player sessions", () => {
  it("uses a separate resume key for each debug frame while preserving the normal key", () => {
    const keys = [1, 2, 3, 4].map((player) => resumeKeyForWindow(`marimo-debug-player-${player}`));
    expect(new Set(keys).size).toBe(4);
    expect(keys).not.toContain(resumeKeyForWindow(""));
    expect(resumeKeyForWindow("marimo-debug-player-5")).toBe("marimo-combo-resume");
    expect(resumeKeyForWindow("")).toBe("marimo-combo-resume");
  });
});

describe("saved names", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("restores both names from local storage", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === "marimo-player-name" ? "Alice" : key === "marimo-room-name" ? "Table" : null,
    });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('value="Alice"');
    expect(html).toContain('value="Table"');
  });

  it.each([1, 2, 3, 4])("defaults debug frame %i to its own player name", (player) => {
    vi.stubGlobal("window", { name: `marimo-debug-player-${player}` });
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === "marimo-player-name" ? "Alice" : null,
    });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain(`value="player${player}"`);
    expect(html).not.toContain('value="Alice"');
  });

  it("restores a debug frame's saved name independently of the normal player name", () => {
    vi.stubGlobal("window", { name: "marimo-debug-player-2" });
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === "marimo-player-name-debug-2" ? "Bob" : key === "marimo-player-name" ? "Alice" : null,
    });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('value="Bob"');
    expect(html).not.toContain('value="Alice"');
  });

  it("offers a single normal-mahjong card and a three/four-player selector", () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('<span class="mode-title">通常麻雀</span>');
    expect(html).not.toContain('<span class="mode-title">三人麻雀</span>');
    expect(html).not.toContain('<span class="mode-title">四人麻雀</span>');
    const setup = html.slice(html.indexOf('class="setup-bar"'));
    expect(setup).toContain("参加人数");
    expect(setup).toContain('<option value="3">3人</option>');
    expect(setup).toContain('<option value="4" selected="">4人</option>');
    expect(html).not.toContain("北抜き");
  });

  it("reports when saved names cannot be read", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("storage unavailable"); } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain("保存された名前を読み込めませんでした。");
  });
});

describe("lobby", () => {
  it("randomizes the opening dealer while preserving room hosting", () => {
    const lobby = new Lobby(Date.now, (limit) => {
      expect(limit).toBe(4);
      return 2;
    });
    for (let index = 1; index <= 4; index++) lobby.register(String(index), `Player ${index}`);
    lobby.create("1", "room", "Room", M_LEAGUE_DEFAULTS, "four", 4, undefined);
    for (let index = 2; index <= 4; index++) lobby.join(String(index), "room");
    expect(lobby.start("1")).toBeUndefined();
    expect(lobby.gameView("1")?.seats.map((seat) => seat.player.id)).toEqual(["3", "4", "1", "2"]);
  });

  it.each([[3, "three"], [4, "four"]] as const)("creates normal mahjong for %i players as %s", (capacity, expectedMode) => {
    const lobby = new Lobby();
    lobby.register("1", "Player");
    const mode = modeForCapacity("four", capacity);
    expect(mode).toBe(expectedMode);
    expect(lobby.create("1", "room", "Room", M_LEAGUE_DEFAULTS, mode, capacity, undefined)).toBeUndefined();
    const room = lobby.snapshot()[0];
    expect(room).toMatchObject({ mode: expectedMode, capacity });
    const html = renderToStaticMarkup(createElement(WaitingScreen, {
      room, player: room.players[0], error: "", onBack: () => {}, onStart: () => {}, onAddBot: () => {}, onRemoveBot: () => {},
    }));
    expect(html).toContain(capacity === 3 ? "三人麻雀" : "四人麻雀");
    expect(html.includes("北抜き")).toBe(capacity === 3);
  });

  it("registers players and synchronizes room membership and host succession", () => {
    const lobby = new Lobby();
    expect(lobby.register("1", " Alice ")).toBeUndefined();
    expect(lobby.register("2", "Bob")).toBeUndefined();
    expect(lobby.create("1", "room", " Mahjong ", M_LEAGUE_DEFAULTS, "four", 4, undefined)).toBeUndefined();
    expect(lobby.join("2", "room")).toBeUndefined();
    expect(lobby.snapshot()[0]).toMatchObject({
      name: "Mahjong", hostId: "1",
      players: [{ id: "1", name: "Alice" }, { id: "2", name: "Bob" }],
      settings: M_LEAGUE_DEFAULTS,
    });

    lobby.disconnect("1");
    expect(lobby.snapshot()[0]).toMatchObject({ hostId: "2", players: [{ id: "2", name: "Bob" }] });
    lobby.leave("2");
    expect(lobby.snapshot()).toEqual([]);
  });

  it("rejects invalid input, duplicate membership, missing rooms and overfilled rooms", () => {
    const lobby = new Lobby();
    expect(lobby.register("0", " ")).toBeDefined();
    expect(lobby.create("0", "r", "room", M_LEAGUE_DEFAULTS, "four", 4, undefined)).toBeDefined();
    for (let i = 1; i <= 5; i++) lobby.register(String(i), `Player ${i}`);
    expect(lobby.create("1", "r", " ", M_LEAGUE_DEFAULTS, "four", 4, undefined)).toBeDefined();
    expect(lobby.create("1", "r", "room", {}, "four", 4, undefined)).toBeDefined();
    for (const seconds of [0, 301, 1.5, NaN]) {
      expect(lobby.create("1", "r", "room", { ...M_LEAGUE_DEFAULTS, timeLimitEnabled: true, timeLimitSeconds: seconds }, "four", 4, undefined)).toBeDefined();
    }
    expect(lobby.create("1", "r", "room", M_LEAGUE_DEFAULTS, "four", 4, undefined)).toBeUndefined();
    expect(lobby.create("1", "s", "room", M_LEAGUE_DEFAULTS, "four", 4, undefined)).toBeDefined();
    expect(lobby.join("2", "missing")).toBeDefined();
    for (let i = 2; i <= 4; i++) expect(lobby.join(String(i), "r")).toBeUndefined();
    expect(lobby.join("5", "r")).toBeDefined();
    expect(lobby.join("2", "r")).toBeDefined();
    expect(lobby.snapshot()[0].players).toHaveLength(4);
    lobby.disconnect("3");
    expect(lobby.join("5", "r")).toBeUndefined();
  });

  it.each([
    ["three", 3], ["combo", 2], ["honki", 3], ["honki", 4],
    ["stack", 3], ["stack", 4], ["raise", 3], ["raise", 4],
    ["open", 3], ["open", 4],
  ])("creates a %s room for %i players and enforces its capacity", (mode, capacity) => {
    const lobby = new Lobby();
    for (let i = 1; i <= capacity + 1; i++) lobby.register(String(i), `Player ${i}`);
    expect(lobby.create("1", "room", "Room", M_LEAGUE_DEFAULTS, mode, capacity)).toBeUndefined();
    expect(lobby.snapshot()[0]).toMatchObject({ mode, capacity, settings: M_LEAGUE_DEFAULTS });
    expect(lobby.snapshot()[0]).not.toHaveProperty("raiseStake");
    for (let i = 2; i <= capacity; i++) expect(lobby.join(String(i), "room")).toBeUndefined();
    expect(lobby.join(String(capacity + 1), "room")).toBeDefined();
    lobby.leave("2");
    expect(lobby.join(String(capacity + 1), "room")).toBeUndefined();
  });

  it("rejects unknown modes and invalid capacities, and does not require a raise stake at room creation", () => {
    const lobby = new Lobby();
    lobby.register("1", "Player");
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "unknown", 4, undefined)).toBeDefined();
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "three", 4, undefined)).toBeDefined();
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "stack", 2, undefined)).toBeDefined();
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "raise", 3)).toBeUndefined();
    expect(lobby.snapshot()).toHaveLength(1);
    expect(lobby.snapshot()[0]).not.toHaveProperty("raiseStake");
  });

  it.each([3, 4])("starts open mahjong for %i players", (capacity) => {
    const lobby = new Lobby();
    for (let index = 1; index <= capacity; index++) lobby.register(String(index), `Player ${index}`);
    lobby.create("1", "room", "Open Table", M_LEAGUE_DEFAULTS, "open", capacity, undefined);
    for (let index = 2; index <= capacity; index++) lobby.join(String(index), "room");
    expect(lobby.start("1")).toBeUndefined();
    expect(lobby.gameView("1")).not.toBeNull();
    expect(lobby.gameView("1")?.openMahjong).not.toBeNull();
  });
});

describe("waiting screen", () => {
  it("shows three-player raise settings and the correct number of seats", () => {
    const player = { id: "1", name: "Player" };
    const room: Room = {
      id: "room", name: "Room", hostId: player.id, players: [player],
      mode: "raise", capacity: 3, spectators: [], settings: { ...M_LEAGUE_DEFAULTS },
    };
    const html = renderToStaticMarkup(createElement(WaitingScreen, {
      room, player, error: "", onBack: () => {}, onStart: () => {}, onAddBot: () => {}, onRemoveBot: () => {},
    }));
    expect(html).toContain("レイズ麻雀");
    expect(html).toContain("北抜き");
    expect(html).not.toContain("8,000点");
    expect(html).not.toContain("+6翻");
    expect(html).toContain('aria-valuemax="3"');
    expect(html.match(/SEAT \d\d/g)).toHaveLength(3);
  });
});
