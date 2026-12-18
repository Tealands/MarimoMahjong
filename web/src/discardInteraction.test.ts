import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComboGame } from "../../server/src/combo";
import type { Room } from "../../server/src/lobby";
import ComboScreen from "./ComboScreen";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";

const players: [{ id: string; name: string }, { id: string; name: string }] = [
  { id: "a", name: "Alice" }, { id: "b", name: "Bob" },
];

function setup(isMobile = true) {
  const game = new ComboGame(players, false, () => 0).view("a", []);
  const room: Room = {
    id: "room", name: "Room", hostId: "a", players, spectators: [], mode: "combo", capacity: 2,
    settings: { ...M_LEAGUE_DEFAULTS },
  };
  const onDiscard = vi.fn();
  const onRevealOpenTile = vi.fn();
  const props = {
    room, player: players[0], game, connected: true, error: "", isMobile,
    onDiscard, onRevealOpenTile, onCall: vi.fn(), onKan: vi.fn(), onKita: vi.fn(),
    onTsumo: vi.fn(), onAbortNineTerminals: vi.fn(), onLeave: vi.fn(), onEnd: vi.fn(),
  };
  let renderer!: ReactTestRenderer;
  act(() => { renderer = create(createElement(ComboScreen, props)); });
  return { renderer, props, onDiscard, onRevealOpenTile };
}

function tiles(renderer: ReactTestRenderer): ReactTestInstance[] {
  return renderer.root.findAll((node) =>
    node.type === "button" && typeof node.props.className === "string" && node.props.className.includes("hand-tile"));
}

function click(node: ReactTestInstance) {
  act(() => { node.props.onClick(); });
}

describe("discard interaction", () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval, clearInterval }));
    vi.stubGlobal("HTMLElement", class {});
    vi.stubGlobal("HTMLButtonElement", class {});
  });

  afterEach(() => {
    if (renderer) act(() => { renderer!.unmount(); });
    renderer = undefined;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("selects a mobile tile first, switches selection, and discards on the second tap", () => {
    const result = setup();
    renderer = result.renderer;
    click(tiles(renderer)[0]);
    expect(result.onDiscard).not.toHaveBeenCalled();
    expect(tiles(renderer)[0].props["aria-pressed"]).toBe(true);
    click(tiles(renderer)[1]);
    expect(result.onDiscard).not.toHaveBeenCalled();
    expect(tiles(renderer)[0].props["aria-pressed"]).toBe(false);
    expect(tiles(renderer)[1].props["aria-pressed"]).toBe(true);
    click(tiles(renderer)[1]);
    expect(result.onDiscard).toHaveBeenCalledExactlyOnceWith(1, result.props.game.revision, false, false);
  });

  it("requires two taps for the drawn tile and honors riichi selection", () => {
    const result = setup();
    renderer = result.renderer;
    const drawnIndex = result.props.game.seats[0].hand!.length;
    result.props.game.riichiDiscards = [drawnIndex];
    act(() => { renderer!.update(createElement(ComboScreen, result.props)); });
    click(renderer.root.findAllByType("button").find((button) => button.children.includes("リーチ [U]"))!);
    click(tiles(renderer)[drawnIndex]);
    expect(result.onDiscard).not.toHaveBeenCalled();
    click(tiles(renderer)[drawnIndex]);
    expect(result.onDiscard).toHaveBeenCalledExactlyOnceWith(drawnIndex, result.props.game.revision, true, false);
  });

  it("clears selection after a revision change, a seat change, or a pause", () => {
    const result = setup();
    renderer = result.renderer;
    click(tiles(renderer)[0]);
    const changed = { ...result.props, game: { ...result.props.game, revision: result.props.game.revision + 1 } };
    act(() => { renderer!.update(createElement(ComboScreen, changed)); });
    click(tiles(renderer)[0]);
    expect(result.onDiscard).not.toHaveBeenCalled();
    act(() => { renderer!.update(createElement(ComboScreen, { ...changed, connected: false })); });
    act(() => { renderer!.update(createElement(ComboScreen, changed)); });
    click(tiles(renderer)[0]);
    expect(result.onDiscard).not.toHaveBeenCalled();
    click(renderer.root.findByProps({ "aria-label": "南家の視点に切り替え" }));
    click(renderer.root.findByProps({ "aria-label": "東家の視点に切り替え" }));
    click(tiles(renderer)[0]);
    expect(result.onDiscard).not.toHaveBeenCalled();
    click(tiles(renderer)[0]);
    expect(result.onDiscard).toHaveBeenCalledOnce();
  });

  it("keeps desktop single-click discards and immediate open-mahjong reveals", () => {
    const desktop = setup(false);
    renderer = desktop.renderer;
    click(tiles(renderer)[0]);
    expect(desktop.onDiscard).toHaveBeenCalledOnce();
    act(() => { renderer!.unmount(); });

    const mobile = setup();
    renderer = mobile.renderer;
    const game = { ...mobile.props.game, openMahjong: { pending: true, candidates: [0] } };
    act(() => { renderer!.update(createElement(ComboScreen, { ...mobile.props, game })); });
    click(tiles(renderer)[0]);
    expect(mobile.onRevealOpenTile).toHaveBeenCalledExactlyOnceWith(0, game.revision);
    expect(mobile.onDiscard).not.toHaveBeenCalled();
  });

  it("preserves keyboard selection and does not count it as a mobile tap", () => {
    const result = setup();
    renderer = result.renderer;
    const key = (name: string, code: string) => {
      const event = Object.assign(new Event("keydown", { cancelable: true }), { key: name, code });
      act(() => { window.dispatchEvent(event); });
    };
    key("1", "Digit1");
    click(tiles(renderer)[0]);
    expect(result.onDiscard).not.toHaveBeenCalled();
    key("Enter", "Enter");
    expect(result.onDiscard).toHaveBeenCalledOnce();
  });

  it("shows the server countdown despite clock skew and freezes it during the grace period", () => {
    vi.useFakeTimers();
    vi.setSystemTime(200_000);
    Object.assign(window, { setInterval, clearInterval });
    const result = setup();
    renderer = result.renderer;
    const game = {
      ...result.props.game,
      disconnected: ["b"],
      pausedForDisconnect: true,
      timeLimit: { deadline: 140_000, pauseUntil: 110_000, serverNow: 100_000 },
    };
    act(() => { renderer!.update(createElement(ComboScreen, { ...result.props, game })); });
    expect(renderer.root.findByProps({ role: "timer" }).children.join("")).toContain("30 秒");
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(renderer.root.findByProps({ role: "timer" }).children.join("")).toContain("30 秒");
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(renderer.root.findByProps({ role: "timer" }).children.join("")).toContain("25 秒");
  });
});
