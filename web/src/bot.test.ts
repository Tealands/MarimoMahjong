import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chooseBotAction, type BotKind } from "../../server/src/bot";
import { ComboGame, type ComboView } from "../../server/src/combo";
import { Lobby } from "../../server/src/lobby";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";
import WaitingScreen from "./WaitingScreen";

const players = [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }];

function botView(hand: number[], drawn: number | null): ComboView {
  const game = new ComboGame(players, false, undefined, false, { kita: true });
  const view = game.view("a", []);
  view.seats[0].hand = hand;
  view.seats[0].drawn = drawn;
  view.riichiDiscards = [];
  view.selfKans = [];
  view.canTsumo = false;
  view.canKita = false;
  return view;
}

describe("CPU strategy", () => {
  it("keeps unique terminals and honors for thirteen orphans", () => {
    const hand = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const view = botView(hand, 10);
    expect(chooseBotAction("kokushi", "a", view)).toMatchObject({ type: "discard", index: 13 });
  });

  it("keeps pairs for seven pairs rather than retaining a third copy", () => {
    const hand = [9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 20];
    const view = botView(hand, 9);
    const action = chooseBotAction("chiitoitsu", "a", view);
    expect(action).toMatchObject({ type: "discard" });
    if (action?.type !== "discard") throw new Error("Missing discard");
    expect([...hand, 9][action.index]).toBe(9);
  });

  it("keeps pairs and triplets for all triplets", () => {
    const hand = [9, 9, 9, 10, 10, 10, 11, 11, 12, 12, 13, 13, 20];
    expect(chooseBotAction("toitoi", "a", botView(hand, 21))).toMatchObject({ type: "discard", index: 13 });
  });

  it.each(["kokushi", "chiitoitsu", "toitoi"] as const)("takes a win regardless of the %s target", (kind) => {
    const view = botView([0, 8], 9);
    view.canTsumo = true;
    expect(chooseBotAction(kind, "a", view)).toEqual({ type: "tsumo", revision: 0 });
    view.calls = { from: 1, tile: 9, source: "discard", options: [{
      seat: 0, choices: [{ kind: "ron", indices: [], tiles: [], forbidden: [] }],
    }] };
    expect(chooseBotAction(kind, "a", view)).toEqual({ type: "call", seat: 0, choice: 0, revision: 0 });
  });

  it("only calls pon or kan for the triplets strategy", () => {
    const view = botView([9, 9, 10, 11], null);
    view.calls = { from: 1, tile: 9, source: "discard", options: [{
      seat: 0,
      choices: [
        { kind: "chi", indices: [2, 3], tiles: [10, 11], forbidden: [9] },
        { kind: "pon", indices: [0, 1], tiles: [9, 9], forbidden: [9] },
      ],
    }] };
    expect(chooseBotAction("toitoi", "a", view)).toMatchObject({ type: "call", choice: 1 });
    expect(chooseBotAction("kokushi", "a", view)).toMatchObject({ type: "call", choice: null });
    expect(chooseBotAction("chiitoitsu", "a", view)).toMatchObject({ type: "call", choice: null });
  });

  it("respects forbidden discards, riichi and north extraction", () => {
    const view = botView([0, 8, 30], 9);
    view.seats[0].forbidden = [0, 8, 30];
    expect(chooseBotAction("toitoi", "a", view)).toMatchObject({ type: "discard", index: 3 });
    view.seats[0].forbidden = [];
    view.seats[0].riichi = true;
    expect(chooseBotAction("kokushi", "a", view)).toMatchObject({ type: "discard", index: 3 });
    view.canKita = true;
    expect(chooseBotAction("toitoi", "a", view)).toMatchObject({ type: "kita" });
    expect(chooseBotAction("kokushi", "a", view)).toMatchObject({ type: "discard" });
  });

  it("declares riichi on a best-scoring discard and respects interruption", () => {
    const view = botView([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33], 10);
    view.riichiDiscards = [13];
    expect(chooseBotAction("kokushi", "a", view)).toMatchObject({ type: "discard", index: 13, riichi: true });
    view.disconnected = ["b"];
    expect(chooseBotAction("kokushi", "a", view)).toBeNull();
  });
});

function makeRoom(mode: "three" | "four" | "combo" | "stack", count: number): Lobby {
  const lobby = new Lobby();
  lobby.register("a", "Alice");
  expect(lobby.create("a", "room", "Room", M_LEAGUE_DEFAULTS, mode, count, undefined)).toBeUndefined();
  return lobby;
}

describe("CPU rooms", () => {
  it("allows only the host to add and remove valid CPUs, and transfers hosting to a human", () => {
    const lobby = makeRoom("four", 4);
    lobby.register("b", "Bob");
    expect(lobby.addBot("a", "invalid")).toBeDefined();
    expect(lobby.addBot("a", "kokushi")).toBeUndefined();
    expect(lobby.join("b", "room")).toBeUndefined();
    expect(lobby.addBot("b", "toitoi")).toBeDefined();
    const bot = lobby.snapshot()[0].players[1];
    expect(lobby.removeBot("b", bot.id)).toBeDefined();
    expect(lobby.removeBot("a", "b")).toBeDefined();
    expect(lobby.removeBot("a", bot.id)).toBeUndefined();
    expect(lobby.addBot("a", "chiitoitsu")).toBeUndefined();
    const room = lobby.snapshot()[0];
    const remainingBot = room.players.find((player) => player.bot)!;
    const html = renderToStaticMarkup(createElement(WaitingScreen, {
      room, player: room.players[0], error: "", onBack: () => {}, onStart: () => {}, onAddBot: () => {}, onRemoveBot: () => {},
    }));
    expect(html).toContain("CPUを追加");
    expect(html).toContain("CPU・七対子");
    expect(html).toContain("CPU・七対子を削除");
    lobby.leave("a");
    expect(lobby.snapshot()[0].hostId).toBe("b");
    lobby.leave("b");
    expect(lobby.snapshot()).toEqual([]);
    expect(lobby.hasPlayer(remainingBot.id)).toBe(false);
  });

  it.each([
    ["three", 3], ["four", 4], ["combo", 2],
  ] as const)("plays an entire %s game with CPUs without stalling", (mode, capacity) => {
    const lobby = makeRoom(mode, capacity);
    const kinds: BotKind[] = ["kokushi", "chiitoitsu", "toitoi"];
    for (let i = 1; i < capacity; i++) expect(lobby.addBot("a", kinds[i - 1])).toBeUndefined();
    expect(lobby.addBot("a", "kokushi")).toBeDefined();
    expect(lobby.start("a")).toBeUndefined();
    expect(lobby.addBot("a", "kokushi")).toBeDefined();
    expect(lobby.removeBot("a", lobby.snapshot()[0].players[1].id)).toBeDefined();
    for (let steps = 0; steps < 500; steps++) {
      const view = lobby.gameView("a")!;
      if (view.finished) {
        expect(lobby.pendingBotRooms()).toEqual([]);
        expect(lobby.end("a")).toBeUndefined();
        return;
      }
      if (lobby.pendingBotRooms().length) {
        expect(lobby.stepBot("room")).toBe(true);
      } else if (view.calls) {
        expect(view.calls.options.length).toBeGreaterThan(0);
        expect(lobby.respond("a", view.calls.options[0].seat, null, view.revision)).toBeUndefined();
      } else {
        const seat = view.seats[view.turn];
        expect(seat.player.id).toBe("a");
        expect(lobby.discard("a", seat.hand!.length, view.revision)).toBeUndefined();
      }
    }
    throw new Error("CPU game did not finish");
  });

  it("confirms stack walls for CPUs without affecting the human wall", () => {
    const lobby = makeRoom("stack", 3);
    expect(lobby.addBot("a", "kokushi")).toBeUndefined();
    expect(lobby.addBot("a", "chiitoitsu")).toBeUndefined();
    expect(lobby.start("a")).toBeUndefined();
    expect(lobby.stepBot("room")).toBe(true);
    expect(lobby.stepBot("room")).toBe(true);
    expect(lobby.stepBot("room")).toBe(false);
    const view = lobby.stackView("a")!;
    expect(view.phase).toBe("stacking");
    expect(view.players.map((player) => player.ready)).toEqual([false, true, true]);
    expect(lobby.confirmStack("a", view.revision)).toBeUndefined();
    expect(lobby.stackView("a")!.phase).toBe("dealing");
  });

  it("pauses CPU actions while a human is disconnected and resumes afterwards", () => {
    const lobby = makeRoom("three", 3);
    lobby.register("b", "Bob");
    expect(lobby.addBot("a", "toitoi")).toBeUndefined();
    expect(lobby.join("b", "room")).toBeUndefined();
    expect(lobby.start("a")).toBeUndefined();
    const view = lobby.gameView("a")!;
    expect(lobby.discard("a", 13, view.revision)).toBeUndefined();
    expect(lobby.disconnect("b")).toBe(true);
    expect(lobby.pendingBotRooms()).toEqual([]);
    expect(lobby.stepBot("room")).toBe(false);
    expect(lobby.restore("b")).toBe(true);
    const resumed = lobby.gameView("a")!;
    expect(resumed.disconnected).toEqual([]);
    if (lobby.pendingBotRooms().length) expect(lobby.stepBot("room")).toBe(true);
  });
});
