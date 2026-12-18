import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Lobby } from "../../server/src/lobby";
import ComboScreen from "./ComboScreen";
import StackScreen from "./StackScreen";
import WaitingScreen from "./WaitingScreen";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";

function setup(mode: "four" | "three" | "combo" | "stack" = "four") {
  const lobby = new Lobby();
  const count = mode === "combo" ? 2 : mode === "three" ? 3 : 4;
  for (let i = 0; i < count; i++) lobby.register(`p${i}`, `Player ${i}`);
  lobby.register("watcher", "Watcher");
  expect(lobby.create("p0", "room", "Room", M_LEAGUE_DEFAULTS, mode, count, undefined)).toBeUndefined();
  for (let i = 1; i < count; i++) expect(lobby.join(`p${i}`, "room")).toBeUndefined();
  return lobby;
}

describe("spectators", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("joins full waiting rooms separately and cannot start, control or end a game", () => {
    const lobby = setup();
    expect(lobby.join("watcher", "room", "spectator")).toBeUndefined();
    const room = lobby.snapshot()[0];
    expect(room.players).toHaveLength(4);
    expect(room.spectators.map((person) => person.id)).toEqual(["watcher"]);
    const html = renderToStaticMarkup(createElement(WaitingScreen, {
      room, player: room.spectators[0], error: "", onBack: vi.fn(), onStart: vi.fn(), onAddBot: vi.fn(), onRemoveBot: vi.fn(),
    }));
    expect(html).toContain("観客（1人）");
    expect(html).toContain("Watcher（あなた）");
    expect(lobby.start("watcher")).toBeDefined();
    expect(lobby.start("p0")).toBeUndefined();
    const view = lobby.gameView("watcher")!;
    expect(lobby.discard("watcher", 0, view.revision)).toContain("観客");
    expect(lobby.respond("watcher", 0, null, view.revision)).toContain("観客");
    expect(lobby.kan("watcher", "ankan", 0, view.revision)).toContain("観客");
    expect(lobby.kita("watcher", view.revision)).toContain("観客");
    expect(lobby.tsumo("watcher", view.revision)).toContain("観客");
    expect(lobby.revealOpenTile("watcher", 0, view.revision)).toContain("観客");
    expect(lobby.abortNineTerminals("watcher", view.revision)).toContain("観客");
    expect(lobby.end("watcher")).toBeDefined();
    lobby.leave("watcher");
    expect(room.playing).toBe(true);
    expect(lobby.gameView("p0")).not.toBeNull();
    expect(room.spectators).toEqual([]);
  });

  it("shows each player's actual view or all hands without exposing them to players", () => {
    const lobby = setup();
    expect(lobby.start("p0")).toBeUndefined();
    expect(lobby.join("watcher", "room", "spectator")).toBeUndefined();
    for (let seat = 0; seat < 4; seat++) {
      expect(lobby.setSpectatorPerspective("watcher", seat)).toBeUndefined();
      const observed = lobby.gameView("watcher")!;
      const player = lobby.gameView(`p${seat}`)!;
      expect(observed.spectatorPerspective).toBe(seat);
      expect(observed.seats.map(({ hand, drawn }) => ({ hand, drawn })))
        .toEqual(player.seats.map(({ hand, drawn }) => ({ hand, drawn })));
      expect(observed.selfKans).toEqual([]);
      expect(observed.canTsumo).toBe(false);
    }
    expect(lobby.setSpectatorPerspective("watcher", 4)).toBeDefined();
    expect(lobby.setSpectatorPerspective("p0", "all")).toBeDefined();
    expect(lobby.setSpectatorPerspective("watcher", "all")).toBeUndefined();
    expect(lobby.gameView("watcher")!.seats.every((seat) => seat.hand !== null)).toBe(true);
    expect(lobby.gameView("p0")!.seats.slice(1).every((seat) => seat.hand === null)).toBe(true);
  });

  it("keeps each spectator's selected perspective independent", () => {
    const lobby = setup();
    lobby.register("watcher2", "Second");
    lobby.join("watcher", "room", "spectator");
    lobby.join("watcher2", "room", "spectator");
    lobby.start("p0");
    lobby.setSpectatorPerspective("watcher", "all");
    lobby.setSpectatorPerspective("watcher2", 2);
    expect(lobby.gameView("watcher")!.seats.every((seat) => seat.hand !== null)).toBe(true);
    expect(lobby.gameView("watcher2")!.seats.map((seat) => seat.hand !== null)).toEqual([false, false, true, false]);
  });

  it("preserves both partner hands in a combo player perspective", () => {
    const lobby = setup("combo");
    lobby.join("watcher", "room", "spectator");
    lobby.start("p0");
    lobby.setSpectatorPerspective("watcher", 1);
    const view = lobby.gameView("watcher")!;
    expect(view.seats.map((seat) => seat.hand !== null)).toEqual([true, true, false, false]);
    lobby.setSpectatorPerspective("watcher", 2);
    expect(lobby.gameView("watcher")!.seats.map((seat) => seat.hand !== null)).toEqual([false, false, true, true]);
  });

  it("limits three-player views to three seats plus all hands", () => {
    const lobby = setup("three");
    lobby.join("watcher", "room", "spectator");
    lobby.start("p0");
    expect(lobby.setSpectatorPerspective("watcher", 2)).toBeUndefined();
    expect(lobby.setSpectatorPerspective("watcher", 3)).toBeDefined();
    const room = lobby.snapshot()[0];
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room, player: room.spectators[0], game: lobby.gameView("watcher")!, connected: true, error: "",
      onSpectatorPerspective: vi.fn(), onDiscard: vi.fn(), onCall: vi.fn(), onKan: vi.fn(), onKita: vi.fn(), onTsumo: vi.fn(),
      onAbortNineTerminals: vi.fn(), onLeave: vi.fn(), onEnd: vi.fn(),
    }));
    expect(html).toContain("西家・Player 2");
    expect(html).not.toContain("北家・Player");
    expect(html).toContain("全員の手牌");
  });

  it("does not pause the game on spectator disconnect and permits restoring or leaving", () => {
    const lobby = setup();
    lobby.join("watcher", "room", "spectator");
    lobby.start("p0");
    expect(lobby.disconnect("watcher")).toBe(true);
    const view = lobby.gameView("p0")!;
    expect(view.disconnected).toEqual([]);
    expect(view.pausedForDisconnect).toBe(false);
    expect(lobby.discard("p0", view.seats[0].hand!.length, view.revision)).toBeUndefined();
    expect(lobby.restore("watcher")).toBe(true);
    expect(lobby.gameView("watcher")).not.toBeNull();
    lobby.leave("watcher");
    expect(lobby.gameView("p0")).not.toBeNull();
  });

  it("keeps spectators in the waiting room when a player ends the game, and removes the room with the last player", () => {
    const lobby = setup("combo");
    lobby.join("watcher", "room", "spectator");
    lobby.start("p0");
    lobby.leave("p0");
    expect(lobby.gameView("watcher")).toBeNull();
    expect(lobby.snapshot()[0].spectators[0].id).toBe("watcher");
    expect(lobby.snapshot()[0].playing).toBe(false);
    lobby.leave("p1");
    expect(lobby.snapshot()).toEqual([]);
    expect(lobby.hasPlayer("watcher")).toBe(true);
    expect(lobby.join("watcher", "room", "spectator")).toBeDefined();
  });

  it("shows stack perspectives and reveals only dealt hands in all-hands mode", () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const lobby = setup("stack");
    lobby.join("watcher", "room", "spectator");
    lobby.start("p0");
    lobby.setSpectatorPerspective("watcher", 2);
    expect(lobby.stackView("watcher")!.tiles).toEqual(lobby.stackView("p2")!.tiles);
    expect(lobby.swapStack("watcher", 0, 1, 0)).toContain("観客");
    expect(lobby.confirmStack("watcher", 0)).toContain("観客");
    lobby.setSpectatorPerspective("watcher", "all");
    expect(lobby.stackView("watcher")!.tiles).toEqual([]);
    expect(lobby.stackView("watcher")!.ownWall).toEqual([]);
    for (let i = 0; i < 4; i++) {
      const playerView = lobby.stackView(`p${i}`)!;
      expect(lobby.confirmStack(`p${i}`, playerView.revision)).toBeUndefined();
    }
    vi.advanceTimersByTime(4 * 800);
    const all = lobby.stackView("watcher")!;
    expect(all.phase).toBe("dealing");
    expect(all.knownHands.filter((hand) => hand !== null).every((hand) => hand!.hiddenCount === 0)).toBe(true);
    expect(all.knownHands.reduce((sum, hand) => sum + (hand?.tiles.length ?? 0), all.hand.length)).toBe(16);
    const room = lobby.snapshot()[0];
    const html = renderToStaticMarkup(createElement(StackScreen, {
      room, player: room.spectators[0], stack: all, connected: true, error: "",
      onSpectatorPerspective: vi.fn(), onSwap: vi.fn(), onConfirm: vi.fn(), onTick: vi.fn(), onLeave: vi.fn(), onEnd: vi.fn(),
    }));
    expect(html).toContain("全員の配られた手牌を表示");
    expect(html).not.toContain("退出して山積みを終了");
  });

  it("switches spectator UI perspectives without presenting playable tiles", () => {
    const lobby = setup();
    lobby.join("watcher", "room", "spectator");
    lobby.start("p0");
    vi.stubGlobal("window", new EventTarget());
    const room = lobby.snapshot()[0];
    const onDiscard = vi.fn();
    const onSpectatorPerspective = vi.fn((perspective: number | "all") => lobby.setSpectatorPerspective("watcher", perspective));
    const props = {
      room, player: room.spectators[0], game: lobby.gameView("watcher")!, connected: true, error: "",
      onSpectatorPerspective, onDiscard, onCall: vi.fn(), onKan: vi.fn(), onKita: vi.fn(), onTsumo: vi.fn(),
      onAbortNineTerminals: vi.fn(), onLeave: vi.fn(), onEnd: vi.fn(),
    };
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(createElement(ComboScreen, props)); });
    const controls = renderer.root.findByProps({ "aria-label": "観戦する視点" });
    expect(controls.findAllByType("button")).toHaveLength(5);
    act(() => { controls.findAllByType("button")[4].props.onClick(); });
    expect(onSpectatorPerspective).toHaveBeenCalledWith("all");
    act(() => { renderer.update(createElement(ComboScreen, { ...props, game: lobby.gameView("watcher")! })); });
    expect(renderer.root.findAll((node) => node.type === "button" && typeof node.props.className === "string" && node.props.className.includes("hand-tile"))).toHaveLength(0);
    expect(renderer.root.findAll((node) => typeof node.props.className === "string" && node.props.className.includes("combo-side-hand"))).toHaveLength(3);
    expect(onDiscard).not.toHaveBeenCalled();
    act(() => { renderer.unmount(); });
  });

  it("auto-follows the current turn unless disabled or showing all hands", () => {
    const lobby = setup();
    lobby.join("watcher", "room", "spectator");
    lobby.start("p0");
    vi.stubGlobal("window", new EventTarget());
    const room = lobby.snapshot()[0];
    const game = lobby.gameView("watcher")!;
    const onSpectatorPerspective = vi.fn();
    const props = {
      room, player: room.spectators[0], game, connected: true, error: "",
      onSpectatorPerspective, onDiscard: vi.fn(), onCall: vi.fn(), onKan: vi.fn(), onKita: vi.fn(), onTsumo: vi.fn(),
      onAbortNineTerminals: vi.fn(), onLeave: vi.fn(), onEnd: vi.fn(),
    };
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(createElement(ComboScreen, props)); });
    const toggle = () => renderer.root.findByType("input");
    expect(toggle().props.checked).toBe(true);

    const firstTurn = (game.turn + 1) % game.seats.length;
    act(() => { renderer.update(createElement(ComboScreen, { ...props, game: { ...game, turn: firstTurn } })); });
    expect(onSpectatorPerspective).toHaveBeenCalledWith(firstTurn);

    act(() => { toggle().props.onChange({ target: { checked: false } }); });
    expect(toggle().props.checked).toBe(false);
    const secondTurn = (firstTurn + 1) % game.seats.length;
    act(() => { renderer.update(createElement(ComboScreen, { ...props, game: { ...game, turn: secondTurn } })); });
    expect(onSpectatorPerspective).not.toHaveBeenCalledWith(secondTurn);

    act(() => { toggle().props.onChange({ target: { checked: true } }); });
    expect(onSpectatorPerspective).toHaveBeenCalledWith(secondTurn);
    const allHandsGame = { ...game, turn: (secondTurn + 1) % game.seats.length, spectatorPerspective: "all" as const };
    act(() => { renderer.update(createElement(ComboScreen, { ...props, game: allHandsGame })); });
    expect(onSpectatorPerspective).not.toHaveBeenCalledWith(allHandsGame.turn);
    act(() => { renderer.unmount(); });
  });
});
