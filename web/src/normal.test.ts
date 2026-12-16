import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ComboGame } from "../../server/src/combo";
import { Lobby, type Player, type Room } from "../../server/src/lobby";
import ComboScreen from "./ComboScreen";
import WaitingScreen from "./WaitingScreen";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";

const players: Player[] = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase() }));

function gameWithHands(hands: number[][], drawn: number, draws: number[] = [], kita = true): ComboGame {
  const count = hands.length;
  const tiles = Array.from({ length: 136 }, (_, index) => Math.floor(index / 4))
    .filter((tile) => count === 4 || tile < 1 || tile > 7);
  const pool = [...tiles];
  for (const tile of [...hands.flat(), drawn, ...draws]) {
    const index = pool.indexOf(tile);
    if (index < 0) throw new Error(`Not enough tile ${tile}`);
    pool.splice(index, 1);
  }
  const complete = hands.map((hand) => {
    const result = [...hand];
    while (result.length < 13) result.push(pool.pop()!);
    return result;
  });
  const dead = pool.splice(0, 14);
  const target = [...dead, ...pool, ...draws.slice().reverse(), drawn, ...complete.slice().reverse().flat()];
  const moves: number[] = [];
  for (let i = tiles.length - 1; i > 0; i--) {
    const index = tiles.indexOf(target[i]);
    moves.push(index);
    [tiles[i], tiles[index]] = [tiles[index], tiles[i]];
  }
  return new ComboGame(players.slice(0, count), false, () => moves.shift()!, true, { kita });
}

function passCalls(game: ComboGame): void {
  while (game.view("a", []).calls) {
    const owner = players.find((player) => game.view(player.id, []).calls?.options.length);
    if (!owner) throw new Error("Missing call decision");
    const view = game.view(owner.id, []);
    expect(game.respond(owner.id, view.calls!.options[0].seat, null, view.revision, false)).toBeUndefined();
  }
}

describe("normal mahjong", () => {
  it.each([[3, "three", 54], [4, "four", 69]] as const)(
    "starts a %i-player game, protects hands and pauses on disconnect",
    (count, mode, remaining) => {
      const lobby = new Lobby();
      for (const player of players.slice(0, count)) lobby.register(player.id, player.name);
      expect(lobby.create("a", "r", "Room", M_LEAGUE_DEFAULTS, mode, count, undefined)).toBeUndefined();
      for (const player of players.slice(1, count)) expect(lobby.join(player.id, "r")).toBeUndefined();
      const room = lobby.snapshot()[0];
      const waiting = renderToStaticMarkup(createElement(WaitingScreen, {
        room, player: players[0], error: "", onBack: () => {}, onStart: () => {}, onAddBot: () => {}, onRemoveBot: () => {},
      }));
      expect(waiting).toContain("対局を開始できます。");
      expect(lobby.start("b")).toBeDefined();
      expect(lobby.start("a")).toBeUndefined();
      const view = lobby.gameView("a")!;
      expect(view.seats.map((seat) => seat.player.id)).toEqual(players.slice(0, count).map((player) => player.id));
      expect(view.remainingTiles).toBe(remaining);
      expect(view.seats[0].hand).toHaveLength(13);
      expect(view.seats[0].drawn).not.toBeNull();
      expect(view.seats.slice(1).every((seat) => seat.hand === null)).toBe(true);
      expect(lobby.discard("b", 13, view.revision)).toBeDefined();
      expect(lobby.disconnect("b")).toBe(true);
      expect(lobby.discard("a", 13, view.revision)).toContain("復帰");
      expect(lobby.restore("b")).toBe(true);
      expect(lobby.discard("a", 13, view.revision)).toBeUndefined();
    },
  );

  it("uses only the 108 sanma tiles and does not allow chi", () => {
    const game = gameWithHands([[9], [10, 11], []], 18);
    const before = game.view("a", []);
    expect(before.remainingTiles).toBe(54);
    expect(game.discard("a", before.seats[0].hand!.indexOf(9), before.revision, false)).toBeUndefined();
    const response = game.view("b", []).calls?.options.flatMap((item) => item.choices) ?? [];
    expect(response.some((choice) => choice.kind === "chi")).toBe(false);
    passCalls(game);
    const next = game.view("b", []);
    expect(next.turn).toBe(1);
    expect([...next.seats[1].hand!, next.seats[1].drawn!].every((tile) => tile < 1 || tile > 7)).toBe(true);
  });

  it("permits chi in four-player normal mahjong", () => {
    const game = gameWithHands([[9], [10, 11], [], []], 18);
    const view = game.view("a", []);
    expect(game.discard("a", view.seats[0].hand!.indexOf(9), view.revision, false)).toBeUndefined();
    expect(game.view("b", []).calls?.options[0].choices.some((choice) => choice.kind === "chi")).toBe(true);
  });

  it("extracts north from hand or draw, replaces from the live wall and publishes the count", () => {
    const game = gameWithHands([[30], [], []], 9, [30, 10]);
    let view = game.view("a", []);
    expect(view.canKita).toBe(true);
    expect(game.kita("b", view.revision, false)).toBeDefined();
    expect(game.kita("a", view.revision, true)).toBeDefined();
    expect(game.kita("a", view.revision, false)).toBeUndefined();
    expect(game.kita("a", view.revision, false)).toBeDefined();
    view = game.view("a", []);
    expect(view.seats[0].hand).toContain(9);
    expect(view.seats[0].drawn).toBe(30);
    expect(view.remainingTiles).toBe(53);
    expect(game.view("b", []).seats[0].kita).toBe(1);
    expect(game.kita("a", view.revision, false)).toBeUndefined();
    view = game.view("a", []);
    expect(view.seats[0].drawn).toBe(10);
    expect(view.seats[0].kita).toBe(2);
    expect(view.remainingTiles).toBe(52);
    const room: Room = { id: "r", name: "Room", hostId: "a", players: players.slice(0, 3), mode: "three", capacity: 3, settings: { ...M_LEAGUE_DEFAULTS } };
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room, player: players[0], game: view, connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
    }));
    expect(html).toContain("三人麻雀");
    expect(html).toContain("北抜き 2枚");
    expect(html).not.toContain('player-top');
  });

  it("respects the north-extraction setting and forbids extraction in four-player games", () => {
    for (const game of [
      gameWithHands([[30], [], []], 9, [], false),
      gameWithHands([[30], [], [], []], 9),
    ]) {
      expect(game.view("a", []).canKita).toBe(false);
      expect(game.kita("a", 0, false)).toBeDefined();
    }
  });

  it.each([[30, true], [9, false]] as const)(
    "allows only drawn north after riichi (next tile %i)",
    (next, allowed) => {
      const hand = [10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 30];
      const game = gameWithHands([hand, [], []], 18, [19, 20, next]);
      let view = game.view("a", []);
      expect(view.riichiDiscards).toContain(13);
      expect(game.discard("a", 13, view.revision, false, true)).toBeUndefined();
      passCalls(game);
      for (const id of ["b", "c"]) {
        view = game.view(id, []);
        expect(game.discard(id, view.seats[view.turn].hand!.length, view.revision, false)).toBeUndefined();
        passCalls(game);
      }
      view = game.view("a", []);
      expect(view.seats[0].drawn).toBe(next);
      expect(view.canKita).toBe(allowed);
      if (allowed) {
        expect(game.kita("a", view.revision, false)).toBeUndefined();
        const after = game.view("a", []);
        expect(after.seats[0].riichi).toBe(true);
        expect(after.seats[0].hand).toContain(30);
        expect(after.seats[0].kita).toBe(1);
      } else expect(game.kita("a", view.revision, false)).toBeDefined();
    },
  );

  it("does not apply four-winds abortive draw after only three matching discards", () => {
    const game = gameWithHands([[27], [27], [27]], 9, [10, 11, 12]);
    for (const id of ["a", "b", "c"]) {
      const view = game.view(id, []);
      expect(game.discard(id, view.seats[view.turn].hand!.indexOf(27), view.revision, false)).toBeUndefined();
      passCalls(game);
    }
    expect(game.view("a", []).finished).toBe(false);
    expect(game.view("a", []).turn).toBe(0);
  });

  it("does not apply four-riichi abortive draw to three riichi declarations", () => {
    const pairs = (start: number) => Array.from({ length: 6 }, (_, index) => [start + index, start + index]).flat();
    const game = gameWithHands([
      [...pairs(9), 15], [...pairs(18), 24], [...pairs(27), 33],
    ], 8, [16, 25, 0]);
    for (const id of ["a", "b", "c"]) {
      const view = game.view(id, []);
      expect(view.riichiDiscards).toContain(13);
      expect(game.discard(id, 13, view.revision, false, true)).toBeUndefined();
      passCalls(game);
    }
    expect(game.view("a", []).finished).toBe(false);
    expect(game.view("a", []).seats.every((seat) => seat.riichi)).toBe(true);
  });

  it.each([3, 4])("allows a %i-player concealed kan and draws a replacement", (count) => {
    const game = gameWithHands([[9, 9, 9, 9], ...Array.from({ length: count - 1 }, () => [])], 18);
    const before = game.view("a", []);
    expect(before.selfKans).toContainEqual({ kind: "ankan", tile: 9 });
    expect(game.kan("a", "ankan", 9, before.revision, false)).toBeUndefined();
    passCalls(game);
    const after = game.view("a", []);
    expect(after.seats[0].melds[0].kind).toBe("ankan");
    expect(after.seats[0].drawn).not.toBeNull();
    expect(after.remainingTiles).toBe(before.remainingTiles - 1);
    expect(after.doraIndicators).toHaveLength(2);
  });

  it.each([3, 4])("finishes a %i-player game when the live wall runs out", (count) => {
    const game = gameWithHands(Array.from({ length: count }, () => []), 9);
    let turns = 0;
    while (!game.view("a", []).finished) {
      const current = game.view("a", []);
      const owner = players[current.turn].id;
      const view = game.view(owner, []);
      expect(game.discard(owner, view.seats[view.turn].hand!.length, view.revision, false)).toBeUndefined();
      passCalls(game);
      turns++;
      expect(turns).toBeLessThan(80);
    }
    expect(turns).toBe(count === 3 ? 55 : 70);
    expect(game.view("a", []).remainingTiles).toBe(0);
  });

  it.each([3, 4])("allows a %i-player dealer to win by tsumo", (count) => {
    const hand = [9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 26, 27];
    const game = gameWithHands([hand, ...Array.from({ length: count - 1 }, () => [])], 27);
    expect(game.view("a", []).canTsumo).toBe(true);
    expect(game.tsumo("a", 0, false)).toBeUndefined();
    expect(game.view("b", []).result).toEqual({ kind: "tsumo", winners: [0], from: null, tile: 27 });
    expect(game.view("b", []).seats[0].hand).toEqual(hand);
  });

  it("prioritizes ron over pon on a three-player discard", () => {
    const waiting = [9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 26, 27];
    const game = gameWithHands([[27], waiting, [27, 27]], 8);
    let view = game.view("a", []);
    expect(game.discard("a", view.seats[0].hand!.indexOf(27), view.revision, false)).toBeUndefined();
    view = game.view("c", []);
    const pon = view.calls!.options[0];
    expect(game.respond("c", pon.seat, pon.choices.findIndex((choice) => choice.kind === "pon"), view.revision, false)).toBeUndefined();
    view = game.view("b", []);
    const ron = view.calls!.options[0];
    expect(game.respond("b", ron.seat, ron.choices.findIndex((choice) => choice.kind === "ron"), view.revision, false)).toBeUndefined();
    expect(game.view("a", []).result).toEqual({ kind: "ron", winners: [1], from: 0, tile: 27 });
    expect(game.view("a", []).seats[2].melds).toHaveLength(0);
  });
});
