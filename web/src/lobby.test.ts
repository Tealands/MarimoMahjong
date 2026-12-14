import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Lobby, type Room } from "../../server/src/lobby";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";
import WaitingScreen from "./WaitingScreen";
import App from "./App";

describe("saved names", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("restores both names from local storage", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === "shigers-player-name" ? "Alice" : key === "shigers-room-name" ? "Table" : null,
    });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('value="Alice"');
    expect(html).toContain('value="Table"');
  });

  it("reports when saved names cannot be read", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("storage unavailable"); } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain("保存された名前を読み込めませんでした。");
  });
});

describe("lobby", () => {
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
    ["three", 3], ["combo", 2], ["honki", 4],
    ["stack", 3], ["stack", 4], ["raise", 3], ["raise", 4],
  ])("creates a %s room for %i players and enforces its capacity", (mode, capacity) => {
    const lobby = new Lobby();
    for (let i = 1; i <= capacity + 1; i++) lobby.register(String(i), `Player ${i}`);
    const stake = mode === "raise" ? 8000 : undefined;
    expect(lobby.create("1", "room", "Room", M_LEAGUE_DEFAULTS, mode, capacity, stake)).toBeUndefined();
    expect(lobby.snapshot()[0]).toMatchObject({ mode, capacity, settings: M_LEAGUE_DEFAULTS });
    expect(lobby.snapshot()[0].raiseStake).toBe(stake);
    for (let i = 2; i <= capacity; i++) expect(lobby.join(String(i), "room")).toBeUndefined();
    expect(lobby.join(String(capacity + 1), "room")).toBeDefined();
    lobby.leave("2");
    expect(lobby.join(String(capacity + 1), "room")).toBeUndefined();
  });

  it("rejects unknown modes, invalid capacities and invalid raise stakes", () => {
    const lobby = new Lobby();
    lobby.register("1", "Player");
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "unknown", 4, undefined)).toBeDefined();
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "three", 4, undefined)).toBeDefined();
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "stack", 2, undefined)).toBeDefined();
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "raise", 3, 3000)).toBeDefined();
    expect(lobby.create("1", "r", "Room", M_LEAGUE_DEFAULTS, "raise", 3, undefined)).toBeDefined();
    expect(lobby.snapshot()).toEqual([]);
  });
});

describe("waiting screen", () => {
  it("shows three-player raise settings and the correct number of seats", () => {
    const player = { id: "1", name: "Player" };
    const room: Room = {
      id: "room", name: "Room", hostId: player.id, players: [player],
      mode: "raise", capacity: 3, raiseStake: 8000, settings: { ...M_LEAGUE_DEFAULTS },
    };
    const html = renderToStaticMarkup(createElement(WaitingScreen, {
      room, player, error: "", onBack: () => {}, onStart: () => {},
    }));
    expect(html).toContain("レイズ麻雀");
    expect(html).toContain("北抜き");
    expect(html).toContain("8,000点");
    expect(html).toContain("+6翻");
    expect(html).toContain('aria-valuemax="3"');
    expect(html.match(/SEAT \d\d/g)).toHaveLength(3);
  });
});
