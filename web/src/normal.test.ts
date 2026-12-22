import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ComboGame, type MatchState } from "../../server/src/combo";
import { isWinningHand } from "../../server/src/hand";
import { scoreHonki } from "../../server/src/honkiScore";
import { Lobby, type Player, type Room } from "../../server/src/lobby";
import ComboScreen from "./ComboScreen";
import WaitingScreen from "./WaitingScreen";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";

const players: Player[] = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase() }));

function gameWithHands(hands: number[][], drawn: number, draws: number[] = [], kita = true, honki = false, deadTiles?: number[], match?: MatchState, raise = false): ComboGame {
  const count = hands.length;
  const tiles = Array.from({ length: 136 }, (_, index) => Math.floor(index / 4))
    .filter((tile) => count === 4 || tile < 1 || tile > 7);
  const pool = [...tiles];
  for (const tile of [...hands.flat(), drawn, ...draws, ...deadTiles ?? []]) {
    const index = pool.indexOf(tile);
    if (index < 0) throw new Error(`Not enough tile ${tile}`);
    pool.splice(index, 1);
  }
  const complete = hands.map((hand) => {
    const result = [...hand];
    while (result.length < 13) result.push(pool.pop()!);
    return result;
  });
  const dead = deadTiles ?? pool.splice(0, 14);
  const target = [...dead, ...pool, ...draws.slice().reverse(), drawn, ...complete.slice().reverse().flat()];
  const moves: number[] = [];
  for (let i = tiles.length - 1; i > 0; i--) {
    const index = tiles.indexOf(target[i]);
    moves.push(index);
    [tiles[i], tiles[index]] = [tiles[index], tiles[i]];
  }
  return new ComboGame(players.slice(0, count), false, () => moves.shift()!, true, { kita, ...(raise ? { raise: true } : {}) }, undefined,
    honki ? { round: 0, scores: Array(count).fill(match?.startingPoints ?? 25000), revision: 0, openTanyao: true, ippatsuUradora: true } : undefined,
    undefined, match);
}

function matchState(count: number, matchLength: "east" | "half" = "half", round = 0): MatchState {
  const scores = Object.fromEntries(players.slice(0, count).map((player) => [player.id, 25000]));
  return {
    matchLength, startingPoints: 25000, sanmaTsumoLoss: true, dealerTenpaiRepeat: false,
    agariYame: false, bust: false, round, honba: 0, riichiPot: 0, scores,
  };
}

function passCalls(game: ComboGame): void {
  while (game.view("a", []).calls) {
    const owner = players.find((player) => game.view(player.id, []).calls?.options.length);
    if (!owner) throw new Error("Missing call decision");
    const view = game.view(owner.id, []);
    expect(game.respond(owner.id, view.calls!.options[0].seat, null, view.revision, false)).toBeUndefined();
  }
}

describe("call priority", () => {
  it("places a pon called from the opposite seat at the middle in three-player mahjong", () => {
    const game = gameWithHands([[9, 9], [], []], 26);
    game["turn"] = 2;
    game["seats"][2].drawn = 9;
    const discard = game.view("c", []);
    expect(game.discard("c", 13, discard.revision, false)).toBeUndefined();
    expect(game.view("c", []).seats[2].river).toEqual([{ tile: 9, tsumoCut: true, called: false }]);

    const oppositePon = game.view("a", []);
    const oppositePonChoice = oppositePon.calls!.options[0].choices.findIndex((choice) => choice.kind === "pon");
    expect(oppositePonChoice).toBeGreaterThanOrEqual(0);
    expect(game.respond("a", 0, oppositePonChoice, oppositePon.revision, false)).toBeUndefined();
    expect(game.view("c", []).seats[0].melds[0]).toEqual({ kind: "pon", tiles: [9, 9, 9], from: 2, calledIndex: 1 });
    expect(game.view("c", []).seats[2].river).toEqual([{ tile: 9, tsumoCut: true, called: true }]);
  });

  it("waits for another player to decide ron after a pon in three-player mahjong", () => {
    const ronHand = [10, 11, 0, 0, 0, 18, 19, 20, 27, 27, 27, 28, 28];
    const game = gameWithHands([[9], [9, 9], ronHand], 26);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(9), 0, false)).toBeUndefined();
    const pon = game.view("b", []);
    const ponChoice = pon.calls!.options[0].choices.findIndex((choice) => choice.kind === "pon");
    expect(ponChoice).toBeGreaterThanOrEqual(0);
    expect(game.respond("b", 1, ponChoice, pon.revision, false)).toBeUndefined();
    const ron = game.view("c", []);
    const ronChoice = ron.calls!.options[0].choices.findIndex((choice) => choice.kind === "ron");
    expect(ronChoice).toBeGreaterThanOrEqual(0);
    expect(game.respond("c", 2, ronChoice, ron.revision, false)).toBeUndefined();
    expect(game.view("a", []).result).toMatchObject({ kind: "ron", winners: [2] });
  });
});

describe("furiten", () => {
  const waiting = [10, 11, 0, 0, 0, 18, 19, 20, 27, 27, 27, 28, 28];
  const canRon = (game: ComboGame, id: string) =>
    game.view(id, []).calls?.options.some((option) => option.choices.some((choice) => choice.kind === "ron")) ?? false;

  it("blocks all waits when a different winning tile was discarded and called", () => {
    const game = gameWithHands([waiting, [12, 12, 9], [], []], 12);
    let view = game.view("a", []);
    expect(game.discard("a", 13, view.revision, false)).toBeUndefined();
    view = game.view("b", []);
    const pon = view.calls!.options[0].choices.findIndex((choice) => choice.kind === "pon");
    expect(pon).toBeGreaterThanOrEqual(0);
    expect(game.respond("b", 1, pon, view.revision, false)).toBeUndefined();
    passCalls(game);
    view = game.view("b", []);
    expect(view.seats[0].discards).toEqual([]);
    expect(game.discard("b", view.seats[1].hand!.indexOf(9), view.revision, false)).toBeUndefined();
    expect(canRon(game, "a")).toBe(false);
  });

  it.each([false, true])("applies a missed ron until the next draw unless riichi is active (%s)", (riichi) => {
    const game = gameWithHands([[], [], waiting, []], 9, [12, 22, 9, 23]);
    game["seats"][2].riichi = riichi;
    expect(game.discard("a", 13, 0, false)).toBeUndefined();
    expect(canRon(game, "c")).toBe(true);
    passCalls(game);

    let view = game.view("b", []);
    expect(game.discard("b", 13, view.revision, false)).toBeUndefined();
    expect(canRon(game, "c")).toBe(false);
    passCalls(game);

    view = game.view("c", []);
    if (!riichi) {
      expect(view.turn).toBe(2);
      expect(game.discard("c", 13, view.revision, false)).toBeUndefined();
      passCalls(game);
    }
    view = game.view("d", []);
    expect(view.turn).toBe(3);
    expect(game.discard("d", 13, view.revision, false)).toBeUndefined();
    expect(canRon(game, "c")).toBe(!riichi);
  });

  it("allows tsumo despite a missed ron", () => {
    const game = gameWithHands([[], [], waiting, []], 9, [23, 12]);
    expect(game.discard("a", 13, 0, false)).toBeUndefined();
    expect(canRon(game, "c")).toBe(true);
    passCalls(game);
    const view = game.view("b", []);
    expect(game.discard("b", 13, view.revision, false)).toBeUndefined();
    passCalls(game);
    const winning = game.view("c", []);
    expect(winning.canTsumo).toBe(true);
    expect(game.tsumo("c", winning.revision, false)).toBeUndefined();
  });

  it("counts a winning tile missed without yaku as temporary furiten", () => {
    const noYakuHand = [11, 12, 9, 10, 11, 21, 22, 23, 24, 25, 26, 29, 29];
    const game = gameWithHands([[], [], noYakuHand, []], 13, [18]);
    expect(game.discard("a", 13, 0, false)).toBeUndefined();
    expect(canRon(game, "c")).toBe(false);
    expect(game["seats"][2].missedRon).toBe(true);
  });

  it("keeps a passed ron unavailable after a real riichi declaration", () => {
    const hand = [10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 30];
    const game = gameWithHands([hand, [], [], []], 18, [30, 30, 23, 22]);
    expect(game.discard("a", 13, 0, false, true)).toBeUndefined();
    passCalls(game);
    let view = game.view("b", []);
    expect(game.discard("b", 13, view.revision, false)).toBeUndefined();
    expect(canRon(game, "a")).toBe(true);
    passCalls(game);
    view = game.view("c", []);
    expect(game.discard("c", 13, view.revision, false)).toBeUndefined();
    expect(canRon(game, "a")).toBe(false);
  });
});

describe("revealed hands", () => {
  it("shows revealed tiles alongside hidden draws on all opposing sides", () => {
    const game = gameWithHands([[], [], [], []], 1);
    const view = game.view("a", []);
    for (const seat of view.seats.slice(1)) {
      seat.openRiichi = true;
      seat.revealed = [0];
      seat.handCount = 1;
      seat.hasDrawn = true;
    }
    const room: Room = { id: "room", name: "Room", hostId: "a", players, spectators: [], mode: "four", capacity: 4,
      settings: { ...M_LEAGUE_DEFAULTS, openRiichi: true } };
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room, player: players[0], game: view, connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
    }));
    for (const position of ["right", "top", "left"]) {
      expect(html).toMatch(new RegExp(`class="hidden-hand hidden-${position}"[^>]*><span class="game-tile combo-open-revealed"[^>]*><img[^>]*></span><span></span></div>`));
    }
  });
});

describe("honki mahjong", () => {
  const pairs = [0, 0, 1, 1, 3, 3, 4, 4, 6, 6, 7, 7, 8];
  const dead = [27, 27, 27, 28, 29, 30, 31, 32, 33, 18, 19, 20, 21, 22];

  function ron(game: ComboGame, player: string): void {
    const view = game.view(player, []);
    const option = view.calls?.options[0];
    const choice = option?.choices.findIndex((item) => item.kind === "ron") ?? -1;
    expect(choice).toBeGreaterThanOrEqual(0);
    expect(game.respond(player, option!.seat, choice, view.revision, false)).toBeUndefined();
  }

  it("counts an ura indicator only for riichi and detects the 13-han boundary", () => {
    const input = {
      hand: pairs, melds: [], tile: 8, kind: "tsumo" as const, seat: 1, roundWind: 0,
      riichi: true, doubleRiichi: false, openRiichi: false, ippatsu: true,
      ippatsuUradora: true, openTanyao: true, firstTurn: false, rinshan: false,
      chankan: false, lastTile: false, indicators: [], uraIndicators: [7],
    };
    expect(scoreHonki(input).score.han).toBe(13);
    expect(scoreHonki(input).qualifies).toBe(true);
    expect(scoreHonki({ ...input, ippatsuUradora: false }).qualifies).toBe(false);
    expect(scoreHonki({ ...input, riichi: false, ippatsu: false }).qualifies).toBe(false);
  });

  it("recognizes an open yakuman with called melds", () => {
    const result = scoreHonki({
      hand: [0, 1, 2, 27], melds: [
        { kind: "pon", tiles: [31, 31, 31], from: 0, calledIndex: 0 },
        { kind: "pon", tiles: [32, 32, 32], from: 2, calledIndex: 2 },
        { kind: "pon", tiles: [33, 33, 33], from: 3, calledIndex: 1 },
      ], tile: 27, kind: "tsumo", seat: 1, roundWind: 0,
      riichi: false, doubleRiichi: false, openRiichi: false, ippatsu: false,
      ippatsuUradora: true, openTanyao: true, firstTurn: false, rinshan: false,
      chankan: false, lastTile: false, indicators: [], uraIndicators: [],
    });

    expect(result.qualifies).toBe(true);
    expect(result.score.yaku.some((item) => item.name === "大三元")).toBe(true);
  });

  it("counts open riichi as two han and settles a counted yakuman", () => {
    const input = {
      hand: pairs, melds: [], tile: 8, kind: "ron" as const, seat: 1, from: 0, roundWind: 0,
      riichi: true, doubleRiichi: false, openRiichi: true, ippatsu: true,
      ippatsuUradora: true, openTanyao: true, firstTurn: false, rinshan: false,
      chankan: false, lastTile: false, indicators: [], uraIndicators: [7],
    };
    const result = scoreHonki(input);
    expect(result.score.han).toBe(13);
    expect(result.score.yaku).toContainEqual({ name: "オープン立直", han: 2, yakuman: false });
    expect(result.payments).toEqual([-32000, 32000, 0, 0]);
    expect(scoreHonki({ ...input, openRiichi: false }).qualifies).toBe(false);
  });

  it("counts red tiles and repeated ura indicators independently", () => {
    const hand = [...pairs];
    hand[7] = 34;
    const result = scoreHonki({
      hand, melds: [], tile: 8, kind: "tsumo", seat: 1, roundWind: 0,
      riichi: true, doubleRiichi: false, openRiichi: false, ippatsu: true,
      ippatsuUradora: true, openTanyao: true, firstTurn: false, rinshan: false,
      chankan: false, lastTile: false, indicators: [], uraIndicators: [7, 7],
    });
    expect(result.score.yaku).toContainEqual({ name: "裏ドラ", han: 4, yakuman: false });
    expect(result.score.redDora).toBe(1);
    expect(result.score.han).toBe(16);
  });

  it.each([true, false])("settles a riichi tsumo with ura qualification %s", (enough) => {
    const indicators = [...dead];
    if (enough) indicators[5] = 7;
    const game = gameWithHands([pairs, [], [], []], 23, [24, 25, 26, 8], true, true, indicators);
    let view = game.view("a", []);
    expect(game.discard("a", 13, view.revision, false, true)).toBeUndefined();
    expect(game.view("a", []).honki?.uraIndicators).toEqual([]);
    passCalls(game);
    for (const id of ["b", "c", "d"]) {
      view = game.view(id, []);
      expect(game.discard(id, 13, view.revision, false)).toBeUndefined();
      passCalls(game);
    }
    view = game.view("a", []);
    expect(view.canTsumo).toBe(true);
    expect(game.tsumo("a", view.revision, false)).toBeUndefined();
    view = game.view("a", []);
    if (enough) {
      expect(view.scoring[0].han).toBeGreaterThanOrEqual(13);
      expect(view.result?.kind).toBe("tsumo");
      expect(view.honki?.scores).toEqual([73000, 9000, 9000, 9000]);
    } else {
      expect(view.scoring[0].han).toBeLessThan(13);
      expect(view.honki?.chombo).toEqual([0]);
      expect(view.honki?.scores).toEqual([13000, 29000, 29000, 29000]);
    }
  });

  it("prevents a non-riichi player from claiming a sub-yakuman tsumo", () => {
    const game = gameWithHands([pairs, [], [], []], 23, [24, 25, 26, 8], true, true, dead);
    for (const id of ["a", "b", "c", "d"]) {
      const view = game.view(id, []);
      expect(game.discard(id, 13, view.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const view = game.view("a", []);
    expect(view.canTsumo).toBe(false);
    expect(game.tsumo("a", view.revision, false)).toBeDefined();
  });

  it("prevents a non-riichi player from claiming a sub-yakuman ron", () => {
    const game = gameWithHands([[8], pairs, [], []], 9, [], true, true, dead);
    const view = game.view("a", []);
    expect(game.discard("a", view.seats[0].hand!.indexOf(8), view.revision, false)).toBeUndefined();
    expect(game.view("b", []).calls?.options.flatMap((item) => item.choices).some((item) => item.kind === "ron") ?? false).toBe(false);
  });

  it("settles a yakuman ron", () => {
    const orphans = [0, 0, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const game = gameWithHands([[8], orphans, [], []], 10, [], true, true);
    const view = game.view("a", []);
    expect(game.discard("a", view.seats[0].hand!.indexOf(8), view.revision, false)).toBeUndefined();
    ron(game, "b");
    passCalls(game);
    const result = game.view("b", []);
    expect(result.result?.winners).toEqual([1]);
    expect(result.honki?.scores).toEqual([-7000, 57000, 25000, 25000]);
    expect(result.scoring[1].yaku.some((item) => item.name === "国士無双")).toBe(true);
  });

  it.each([true, false])("resolves riichi ron with ura qualification %s", (enough) => {
    const indicators = [...dead];
    if (enough) indicators[5] = 7;
    const game = gameWithHands([pairs, [], [], []], 23, [8], true, true, indicators);
    let view = game.view("a", []);
    expect(game.discard("a", 13, view.revision, false, true)).toBeUndefined();
    passCalls(game);
    view = game.view("b", []);
    expect(game.discard("b", 13, view.revision, false)).toBeUndefined();
    ron(game, "a");
    passCalls(game);
    view = game.view("a", []);
    expect(view.finished).toBe(true);
    expect(view.honki?.uraIndicators).toEqual([indicators[5]]);
    if (enough) {
      expect(view.scoring[0].han).toBeGreaterThanOrEqual(13);
      expect(view.result?.winners).toEqual([0]);
      expect(view.honki?.scores).toEqual([73000, -23000, 25000, 25000]);
    } else {
      expect(view.scoring[0].han).toBeLessThan(13);
      expect(view.result).toBeNull();
      expect(view.honki?.chombo).toEqual([0]);
      expect(view.honki?.scores).toEqual([13000, 29000, 29000, 29000]);
    }
  });

  it("prioritizes a valid ron over a simultaneous riichi chombo", () => {
    const orphans = [0, 0, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const game = gameWithHands([pairs, orphans, [], []], 23, [24, 8], true, true, dead);
    let view = game.view("a", []);
    expect(game.discard("a", 13, view.revision, false, true)).toBeUndefined();
    passCalls(game);
    view = game.view("b", []);
    expect(game.discard("b", 13, view.revision, false)).toBeUndefined();
    passCalls(game);
    view = game.view("c", []);
    expect(game.discard("c", 13, view.revision, false)).toBeUndefined();
    ron(game, "a");
    ron(game, "b");
    passCalls(game);
    view = game.view("a", []);
    expect(view.result?.winners).toEqual([1]);
    expect(view.honki?.chombo).toEqual([]);
    expect(view.honki?.scores).toEqual([24000, 58000, -7000, 25000]);
  });

  it("charges every simultaneous chombo after refunding each riichi stick", () => {
    const game = gameWithHands([pairs, pairs, [], []], 23, [24, 8], true, true, dead);
    let view = game.view("a", []);
    expect(game.discard("a", 13, view.revision, false, true)).toBeUndefined();
    passCalls(game);
    view = game.view("b", []);
    expect(game.discard("b", 13, view.revision, false, true)).toBeUndefined();
    passCalls(game);
    view = game.view("c", []);
    expect(game.discard("c", 13, view.revision, false)).toBeUndefined();
    ron(game, "a");
    ron(game, "b");
    passCalls(game);
    view = game.view("a", []);
    expect(view.honki?.chombo).toEqual([0, 1]);
    expect(view.honki?.scores).toEqual([17000, 21000, 31000, 31000]);
  });

  it.each([true, false])("continues after %s dealer chombo with the right scores and revision", (dealer) => {
    const game = dealer
      ? gameWithHands([pairs, [], [], []], 23, [8], true, true, dead)
      : gameWithHands([[], pairs, [], []], 23, [24, 8], true, true, dead);
    let view = game.view("a", []);
    expect(game.discard("a", 13, view.revision, false, dealer)).toBeUndefined();
    passCalls(game);
    view = game.view("b", []);
    expect(game.discard("b", 13, view.revision, false, !dealer)).toBeUndefined();
    if (!dealer) {
      passCalls(game);
      view = game.view("c", []);
      expect(game.discard("c", 13, view.revision, false)).toBeUndefined();
    }
    ron(game, dealer ? "a" : "b");
    passCalls(game);
    view = game.view("a", []);
    expect(view.honki?.scores).toEqual(dealer ? [13000, 29000, 29000, 29000] : [29000, 17000, 27000, 27000]);
    const lobby = new Lobby();
    for (const player of players) lobby.register(player.id, player.name);
    lobby.create("a", "r", "Room", M_LEAGUE_DEFAULTS, "honki", 4, undefined);
    for (const player of players.slice(1)) lobby.join(player.id, "r");
    expect(lobby.start("a")).toBeUndefined();
    lobby["games"].set("r", game);
    expect(lobby.continueHonki("b", view.revision)).toBeDefined();
    expect(lobby.continueHonki("a", view.revision - 1)).toBeDefined();
    expect(lobby.disconnect("b")).toBe(true);
    expect(lobby.continueHonki("a", view.revision)).toContain("復帰");
    expect(lobby.restore("b")).toBe(true);
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room: lobby.snapshot()[0], player: players[0], game: view, connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {}, onContinueHonki: () => {},
    }));
    expect(html).toContain("チョンボ");
    expect(html).toContain("次の局を開始");
    expect(html).toContain("裏ドラ表示牌");
    expect(lobby.continueHonki("a", view.revision)).toBeUndefined();
    const next = lobby.gameView("a")!;
    expect(next.revision).toBe(view.revision + 1);
    expect(next.honki?.round).toBe(dealer ? 1 : 0);
    expect(next.seats.map((seat) => seat.player.id)).toEqual(dealer ? ["b", "c", "d", "a"] : ["a", "b", "c", "d"]);
    expect(next.honki?.scores).toEqual(dealer ? [29000, 29000, 29000, 13000] : [29000, 17000, 27000, 27000]);
    expect(next.finished).toBe(false);
  });
});

describe("match setup", () => {
  it("shows sanma seats as east, south, west, then an empty seat", () => {
    const game = gameWithHands([[], [], []], 27);
    const room: Room = {
      id: "room", name: "Room", hostId: "a", players: players.slice(0, 3), spectators: [],
      mode: "three", capacity: 3, settings: { ...M_LEAGUE_DEFAULTS },
    };
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room, player: players[0], game: game.view("a", []), connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
    }));

    expect(html).toContain('class="board-player player-bottom combo-player-active"');
    expect(html).toContain('class="board-player player-right "');
    expect(html).toContain('class="board-player player-top "');
    expect(html).toContain('class="board-player player-left sanma-empty-seat"');
    expect(html).toContain('aria-label="空席"');
  });

  it("cycles the sanma empty seat left, top, right, then back", () => {
    const game = gameWithHands([[], [], []], 27);
    const room: Room = {
      id: "room", name: "Room", hostId: "a", players: players.slice(0, 3), spectators: [],
      mode: "three", capacity: 3, settings: { ...M_LEAGUE_DEFAULTS },
    };
    for (const [seatCycle, position] of [[0, "left"], [1, "top"], [2, "right"]] as const) {
      const view = game.view("a", []);
      const html = renderToStaticMarkup(createElement(ComboScreen, {
        room, player: players[0],
        game: { ...view, match: { length: "east", round: 0, honba: 0, riichiPot: 0, scores: [25000, 25000, 25000], seatCycle, finished: false, canContinue: true } },
        connected: true, error: "",
        onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
        onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
      }));
      expect(html).toContain(`class="board-player player-${position} sanma-empty-seat"`);
    }
  });

  it.each([
    ["three", 3, "game"],
    ["four", 4, "game"],
    ["combo", 2, "game"],
    ["honki", 3, "game"],
    ["honki", 4, "game"],
    ["stack", 3, "stack"],
    ["raise", 3, "game"],
    ["open", 4, "game"],
  ] as const)("initializes match settings for %s", (mode, capacity, viewType) => {
    const lobby = new Lobby();
    players.slice(0, capacity).forEach((player) => lobby.register(player.id, player.name));
    const settings = { ...M_LEAGUE_DEFAULTS, matchLength: "east" as const, startingPoints: 30000 };
    expect(lobby.create("a", "match", "Match", settings, mode, capacity)).toBeUndefined();
    players.slice(1, capacity).forEach((player) => lobby.join(player.id, "match"));
    expect(lobby.start("a")).toBeUndefined();
    const match = viewType === "stack" ? lobby.stackView("a")?.match : lobby.gameView("a")?.match;
    expect(match).toMatchObject({ length: "east", round: 0 });
    expect(match!.scores.every((score) => score === 30000)).toBe(true);
  });
});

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
    const room: Room = { id: "r", name: "Room", hostId: "a", players: players.slice(0, 3), spectators: [], mode: "three", capacity: 3, settings: { ...M_LEAGUE_DEFAULTS } };
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room, player: players[0], game: view, connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
    }));
    expect(html).toContain("三人麻雀");
    expect(html).toContain("北抜き 2枚");
    expect(html.match(/aria-label="北（抜き北）"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="東家の副露・抜き北2枚"');
    expect(html).toContain('class="board-player player-top "');
    expect(html).toContain('class="board-player player-left sanma-empty-seat"');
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
      const game = gameWithHands([hand, [], []], 18, [19, 20, next, 9]);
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
      expect(view.turn).toBe(allowed ? 0 : 1);
      expect(view.seats[0].drawn).toBe(allowed ? next : null);
      expect(view.canKita).toBe(allowed);
      if (allowed) {
        expect(game.kita("a", view.revision, false)).toBeUndefined();
        const after = game.view("a", []);
        expect(after.seats[0].riichi).toBe(true);
        expect(after.seats[0].hand).toContain(30);
        expect(after.seats[0].kita).toBe(1);
        expect(after.turn).toBe(1);
        expect(after.seats[0].drawn).toBeNull();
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
    const waiting = [9, 10, 11, 12, 13, 14, 15, 16, 17, 24, 25, 26, 27];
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

  it("does not offer ron for a complete hand without yaku", () => {
    const noYakuHand = [11, 12, 9, 10, 11, 21, 22, 23, 24, 25, 26, 28, 28];
    const game = gameWithHands([[13], noYakuHand, []], 18);
    const view = game.view("a", []);

    expect(isWinningHand([...noYakuHand, 13], 0)).toBe(true);
    expect(game.discard("a", view.seats[0].hand!.indexOf(13), view.revision, false)).toBeUndefined();
    expect(game.view("b", []).calls).toBeNull();
  });

  it.each([3, 4])("settles dealer tsumo payments and repeats the hand for %i players", (count) => {
    const hand = [9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 26, 27];
    const match = matchState(count, "east");
    const game = gameWithHands([hand, ...Array.from({ length: count - 1 }, () => [])], 27, [], true, false, undefined, match);
    expect(game.tsumo("a", 0, false)).toBeUndefined();
    const view = game.view("a", []);
    expect(view.match!.scores.reduce((sum, score, seat) => seat < count ? sum + score : sum, 0)).toBe(count * 25000);
    expect(view.match!.scores[0]).toBeGreaterThan(25000);
    expect(game.nextMatchState()).toMatchObject({ round: 0, honba: 1 });
  });

  it("applies three-player tsumo-loss settings while keeping total points conserved", () => {
    const hand = [9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 26, 27];
    const hands = [hand, [], []];
    const withLossState = matchState(3, "east");
    const withoutLossState = { ...matchState(3, "east"), sanmaTsumoLoss: false };
    const withLoss = gameWithHands(hands, 27, [], true, false, undefined, withLossState);
    const withoutLoss = gameWithHands(hands, 27, [], true, false, undefined, withoutLossState);
    expect(withLoss.tsumo("a", 0, false)).toBeUndefined();
    expect(withoutLoss.tsumo("a", 0, false)).toBeUndefined();
    const lossScores = withLoss.view("a", []).match!.scores;
    const noLossScores = withoutLoss.view("a", []).match!.scores;
    expect(lossScores.slice(0, 3).reduce((sum, score) => sum + score, 0)).toBe(75000);
    expect(noLossScores.slice(0, 3).reduce((sum, score) => sum + score, 0)).toBe(75000);
    expect(noLossScores[0]).toBeGreaterThan(lossScores[0]);
  });

  it.each([
    ["east", null],
    ["half", 4],
  ] as const)("ends or advances after East 4 in %s matches", (matchLength, nextRound) => {
    const count = 4;
    const match = matchState(count, matchLength, 3);
    const game = gameWithHands(Array.from({ length: count }, () => []), 9, [], true, false, undefined, match);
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
    expect(game.nextMatchState()?.round ?? null).toBe(nextRound);
    expect(game.view("a", []).match!.finished).toBe(matchLength === "east");
  });

  it("lets the host advance to the next hand with settled scores", () => {
    const lobby = new Lobby();
    players.forEach((player) => lobby.register(player.id, player.name));
    const settings = { ...M_LEAGUE_DEFAULTS, matchLength: "east" as const };
    lobby.create("a", "match", "Match", settings, "four", 4, undefined);
    players.slice(1).forEach((player) => lobby.join(player.id, "match"));
    expect(lobby.start("a")).toBeUndefined();
    const hand = [9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 26, 27];
    const game = gameWithHands([hand, [], [], []], 27, [], true, false, undefined, matchState(4, "east"));
    lobby["games"].set("match", game);
    expect(game.tsumo("a", 0, false)).toBeUndefined();
    expect(lobby.nextHand("a", game.view("a", []).revision)).toBeUndefined();
    const next = lobby.gameView("a")!;
    expect(next.match).toMatchObject({ round: 0, honba: 1 });
    expect(next.seats[0].player.id).toBe("a");
  });

  it("uses the declared raise amount for the riichi deposit and winner bonus", () => {
    const hand = [10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 30];
    const game = gameWithHands([hand, [], []], 18, [19, 20, 30, 9], true, false, undefined, matchState(3), true);
    const view = game.view("a", []);
    expect(view.riichiDiscards).toContain(13);
    expect(game.discard("a", 13, view.revision, false, true, false, 4000)).toBeUndefined();
    passCalls(game);
    for (const id of ["b", "c"]) {
      const current = game.view(id, []);
      expect(game.discard(id, current.seats[current.turn].hand!.length, current.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const winning = game.view("a", []);
    expect(winning.canTsumo).toBe(true);
    expect(game.tsumo("a", winning.revision, false)).toBeUndefined();
    const after = game.view("a", []);

    expect(after.raiseResult).toEqual({ pot: 4000, bonusHan: 4 });
    expect(after.seats[0].riichi).toBe(true);
  });

  it("rejects invalid and unaffordable raise amounts at declaration time", () => {
    const hand = [10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 30];
    const invalidAmount = gameWithHands([hand, [], []], 18, [], true, false, undefined, matchState(3), true);
    const invalidView = invalidAmount.view("a", []);
    expect(invalidAmount.discard("a", 13, invalidView.revision, false, true, false, 3000)).toContain("供託額");

    const poorMatch = matchState(3);
    poorMatch.scores.a = 3000;
    const unaffordable = gameWithHands([hand, [], []], 18, [], true, false, undefined, poorMatch, true);
    const poorView = unaffordable.view("a", []);
    expect(unaffordable.discard("a", 13, poorView.revision, false, true, false, 4000)).toContain("足りません");
  });

  it("does not ask for a raise rate when advancing to the next hand", () => {
    const lobby = new Lobby();
    players.slice(0, 3).forEach((player) => lobby.register(player.id, player.name));
    const settings = { ...M_LEAGUE_DEFAULTS, matchLength: "east" as const };
    expect(lobby.create("a", "raise-match", "Raise", settings, "raise", 3)).toBeUndefined();
    players.slice(1, 3).forEach((player) => lobby.join(player.id, "raise-match"));
    expect(lobby.start("a")).toBeUndefined();

    const hand = [9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 26, 27];
    const game = gameWithHands([hand, [], []], 27, [], true, false, undefined, matchState(3, "east"), true);
    lobby["games"].set("raise-match", game);
    expect(game.tsumo("a", 0, false)).toBeUndefined();
    const view = game.view("a", []);
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room: lobby.snapshot()[0], player: players[0], game: view, connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {}, onNextHand: () => {},
    }));
    expect(html).not.toContain("次局の供託レート");
    expect(lobby.nextHand("a", view.revision)).toBeUndefined();
    expect(lobby.gameView("a")?.raise).toEqual({ pot: 0 });
  });

});
