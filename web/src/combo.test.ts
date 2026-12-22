import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ComboGame, RED_FIVES, tileType } from "../../server/src/combo";
import { doraNext, isWinningHand, waitingTiles } from "../../server/src/hand";
import { Lobby, type Room } from "../../server/src/lobby";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";
import ComboScreen from "./ComboScreen";
import TileFace, { type Suit } from "./TileFace";
import { gameSounds, playSounds } from "./sounds";
import { saveAudioSettings } from "./audioPreferences";

const players: [{ id: string; name: string }, { id: string; name: string }] = [
  { id: "a", name: "Alice" }, { id: "b", name: "Bob" },
];

function passCalls(game: ComboGame) {
  while (game.view("a", []).calls) {
    const player = players.find(({ id }) => game.view(id, []).calls?.options.length);
    if (!player) throw new Error("Missing call decision");
    const view = game.view(player.id, []);
    expect(game.respond(player.id, view.calls!.options[0].seat, null, view.revision, false)).toBeUndefined();
  }
}

describe("decision time limits", () => {
    function timedLobby(now: () => number, enabled = true) {
      const lobby = new Lobby(now);
      lobby.register("a", "Alice");
      lobby.register("b", "Bob");
      expect(lobby.create("a", "room", "Room", { ...M_LEAGUE_DEFAULTS, timeLimitEnabled: enabled, timeLimitSeconds: 30 }, "combo", 2, undefined)).toBeUndefined();
      expect(lobby.join("b", "room")).toBeUndefined();
      expect(lobby.start("a")).toBeUndefined();
      return lobby;
    }

    it("automatically discards the drawn tile at the deadline, but not when disabled", () => {
      let now = 100_000;
      const lobby = timedLobby(() => now);
      const initial = lobby.gameView("a")!;
      const drawn = initial.seats[0].drawn;
      expect(initial.timeLimit?.deadline).toBe(130_000);
      now = 129_999;
      expect(lobby.advanceTimers()).toBe(false);
      expect(lobby.gameView("a")!.seats[0].discards).toEqual([]);
      now++;
      expect(lobby.advanceTimers()).toBe(true);
      expect(lobby.gameView("a")!.seats[0].discards).toEqual([drawn]);

      const unlimited = timedLobby(() => now, false);
      expect(unlimited.gameView("a")!.timeLimit).toBeNull();
      now += 1_000_000;
      expect(unlimited.advanceTimers()).toBe(false);
      expect(unlimited.gameView("a")!.seats[0].discards).toEqual([]);
    });

    it("does not restart the shared call deadline when another seat responds", () => {
      let now = 100_000;
      const lobby = timedLobby(() => now);
      const game = riggedGame([[RED_FIVES[0]], [4, 4], [4, 0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27], []], 7);
      lobby["games"].set("room", game);
      const initial = lobby.gameView("a")!;
      const index = initial.seats[0].hand!.indexOf(RED_FIVES[0]);
      expect(lobby.discard("a", index, initial.revision)).toBeUndefined();
      const callA = lobby.gameView("a")!;
      const callB = lobby.gameView("b")!;
      expect(callA.calls?.options.length).toBeGreaterThan(0);
      expect(callB.calls?.options.length).toBeGreaterThan(0);
      const deadline = callA.timeLimit!.deadline;
      now += 10_000;
      expect(lobby.respond("a", callA.calls!.options[0].seat, null, callA.revision)).toBeUndefined();
      expect(lobby.gameView("b")!.timeLimit!.deadline).toBe(deadline);
      now = deadline;
      expect(lobby.advanceTimers()).toBe(true);
      expect(lobby.gameView("b")!.calls).toBeNull();
    });

    it("pauses for at most ten seconds after disconnection and resumes with the remaining time", () => {
      let now = 100_000;
      const lobby = timedLobby(() => now);
      expect(lobby.gameView("a")!.timeLimit!.deadline).toBe(130_000);
      now += 5_000;
      lobby.disconnect("b");
      expect(lobby.gameView("a")!.pausedForDisconnect).toBe(true);
      expect(lobby.nextTimerAt()).toBe(115_000);
      expect(lobby.gameView("a")!.timeLimit!.deadline).toBe(140_000);
      now = 115_000;
      expect(lobby.gameView("a")!.pausedForDisconnect).toBe(false);
      expect(lobby.advanceTimers()).toBe(false);
      now = 140_000;
      expect(lobby.advanceTimers()).toBe(true);
      expect(lobby.gameView("a")!.seats[0].discards).toHaveLength(1);
    });

    it("only pauses for the actual disconnected duration when a player reconnects early", () => {
      let now = 100_000;
      const lobby = timedLobby(() => now);
      lobby.gameView("a");
      now += 5_000;
      lobby.disconnect("b");
      now += 3_000;
      expect(lobby.restore("b")).toBe(true);
      const view = lobby.gameView("a")!;
      expect(view.pausedForDisconnect).toBe(false);
      expect(view.timeLimit!.deadline).toBe(133_000);
      now = 132_999;
      expect(lobby.advanceTimers()).toBe(false);
      now++;
      expect(lobby.advanceTimers()).toBe(true);
    });

    it("automatically picks a legal discard after a chi without a drawn tile", () => {
      const game = riggedGame([[4], [3, 5, 6, 4], [], []], 1);
      expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
      chooseCall(game, "a", 1, "chi");
      passCalls(game);
      const before = game.view("a", []);
      const hand = before.seats[1].hand!;
      const expected = hand.find((tile) => !before.seats[1].forbidden.includes(tileType(tile)));
      expect(expected).toBeDefined();
      game.expireTimeDecision();
      expect(game.view("a", []).seats[1].discards).toEqual([expected]);
    });

    it("adjusts the pause if the most recently disconnected player reconnects", () => {
      let now = 100_000;
      const lobby = timedLobby(() => now);
      lobby.gameView("a");
      lobby.disconnect("a");
      now += 4_000;
      lobby.disconnect("b");
      expect(lobby.gameView("b")!.timeLimit!.deadline).toBe(144_000);
      now += 2_000;
      lobby.restore("b");
      expect(lobby.gameView("b")!.timeLimit!.deadline).toBe(140_000);
      now = 110_000;
      expect(lobby.gameView("b")!.pausedForDisconnect).toBe(false);
    });

});

function riggedShuffle(hands: number[][], drawn: number, nextDraws: number[] = [], deadTiles?: number[]): number[] {
  const pool = Array.from({ length: 136 }, (_, index) => {
    const type = Math.floor(index / 4);
    const red = [4, 13, 22].indexOf(type);
    return red >= 0 && index % 4 === 0 ? RED_FIVES[red] : type;
  });
  const take = (tile: number) => {
    const index = pool.indexOf(tile);
    if (index < 0) throw new Error(`Not enough tile ${tile}`);
    pool.splice(index, 1);
  };
  hands.flat().forEach(take);
  [drawn, ...nextDraws].forEach(take);
  if (deadTiles) deadTiles.forEach(take);
  const complete = hands.map((hand) => {
    const result = [...hand];
    while (result.length < 13) result.push(pool.pop()!);
    return result;
  });
  const deadWall = deadTiles ?? pool.splice(0, 14);
  const target = [...deadWall, ...pool, ...[...nextDraws].reverse(), drawn, ...complete.slice().reverse().flat()];
  const current = Array.from({ length: 136 }, (_, index) => {
    const type = Math.floor(index / 4);
    const red = [4, 13, 22].indexOf(type);
    return red >= 0 && index % 4 === 0 ? RED_FIVES[red] : type;
  });
  const moves: number[] = [];
  for (let i = current.length - 1; i > 0; i--) {
    const index = current.indexOf(target[i]);
    moves.push(index);
    [current[i], current[index]] = [current[index], current[i]];
  }
  return moves;
}

function riggedGame(hands: number[][], drawn: number, nextDraws: number[] = [], deadTiles?: number[], abortiveDraws = false,
  options?: { openRiichi: boolean; openRiichiYakuman: boolean; simultaneousWin?: "double" | "head" }): ComboGame {
  const moves = riggedShuffle(hands, drawn, nextDraws, deadTiles);
  return new ComboGame(players, true, () => moves.shift()!, abortiveDraws, undefined, options);
}

function chooseCall(game: ComboGame, player: string, seat: number, kind: "chi" | "pon" | "kan" | "ron") {
  const view = game.view(player, []);
  const options = view.calls?.options.find((item) => item.seat === seat);
  const index = options?.choices.findIndex((choice) => choice.kind === kind) ?? -1;
  expect(index).toBeGreaterThanOrEqual(0);
  expect(game.respond(player, seat, index, view.revision, false)).toBeUndefined();
}

describe("abortive draws", () => {
  const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

  it("allows an eligible player to declare nine terminals, revealing only that hand", () => {
    const game = riggedGame([orphans, [], [], []], 1, [], undefined, true);
    expect(game.view("a", []).canAbortNineTerminals).toBe(true);
    expect(game.view("b", []).canAbortNineTerminals).toBe(false);
    const room: Room = { id: "room", name: "Room", hostId: "a", players, spectators: [], mode: "combo", capacity: 2, settings: { ...M_LEAGUE_DEFAULTS } };
    const props = {
      room, connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {}, onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
    };
    expect(renderToStaticMarkup(createElement(ComboScreen, { ...props, player: players[0], game: game.view("a", []) }))).toContain("九種九牌で流局</button>");
    expect(renderToStaticMarkup(createElement(ComboScreen, { ...props, player: players[1], game: game.view("b", []) }))).not.toContain("九種九牌で流局</button>");
    expect(game.abortNineTerminals("b", 0, false)).toBeDefined();
    expect(game.abortNineTerminals("a", 1, false)).toBeDefined();
    expect(game.abortNineTerminals("a", 0, true)).toBeDefined();
    expect(game.abortNineTerminals("a", 0, false)).toBeUndefined();
    const view = game.view("b", []);
    expect(view.finished).toBe(true);
    expect(view.abortiveDraw).toEqual({ reason: "nineTerminals", seat: 0 });
    expect(view.seats[0].hand).toEqual(orphans);
    expect(view.seats[1].hand).toBeNull();
    expect(game.abortNineTerminals("a", view.revision, false)).toBeDefined();
    const html = renderToStaticMarkup(createElement(ComboScreen, { ...props, player: players[1], game: view }));
    expect(html).toContain("九種九牌で流局しました。");
    expect(html).toContain('aria-label="九種九牌の手牌"');
    expect(html).toContain('id="match-result-title">局結果</h1>');
  });

  it("shows final standings on the match result screen", () => {
    const game = riggedGame([orphans, [], [], []], 1, [], undefined, true);
    game.abortNineTerminals("a", 0, false);
    const view = game.view("b", []);
    const finalView = {
      ...view,
      match: {
        length: "east" as const, round: 7, honba: 0, riichiPot: 0,
        scores: [20000, 35000, 25000, 20000], finished: true, canContinue: false,
      },
    };
    const room: Room = { id: "room", name: "Room", hostId: "a", players, spectators: [], mode: "four", capacity: 4,
      settings: { ...M_LEAGUE_DEFAULTS } };
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room, player: players[0], game: finalView, connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
    }));
    expect(html).toContain('aria-label="最終順位"');
    expect(html.indexOf(">B</span>")).toBeLessThan(html.indexOf(">A（あなた）</span>"));
    expect(html).toContain("待機画面に戻る");
  });

  it("requires nine distinct terminals and honors, and respects the disabled setting", () => {
    const eight = [0, 0, 8, 9, 17, 18, 26, 27, 28, 1, 2, 3, 4];
    const invalid = riggedGame([eight, [], [], []], 5, [], undefined, true);
    expect(invalid.view("a", []).canAbortNineTerminals).toBe(false);
    expect(invalid.abortNineTerminals("a", 0, false)).toBeDefined();
    const disabled = riggedGame([orphans, [], [], []], 1);
    expect(disabled.view("a", []).canAbortNineTerminals).toBe(false);
    expect(disabled.abortNineTerminals("a", 0, false)).toBeDefined();
  });

  it("disallows nine terminals after a call interrupts the first round", () => {
    const game = riggedGame([[4], [4, 4], orphans, []], 7, [], undefined, true);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    chooseCall(game, "a", 1, "pon");
    passCalls(game);
    const state = game.view("a", []);
    expect(game.discard("a", 0, state.revision, false)).toBeUndefined();
    passCalls(game);
    expect(game.view("b", []).turn).toBe(2);
    expect(game.view("b", []).canAbortNineTerminals).toBe(false);
  });

  it("allows nine terminals on a non-dealer's first uninterrupted draw", () => {
    const game = riggedGame([[], orphans, [], []], 7, [1], undefined, true);
    expect(game.discard("a", 13, 0, false)).toBeUndefined();
    passCalls(game);
    const state = game.view("a", []);
    expect(state.turn).toBe(1);
    expect(state.canAbortNineTerminals).toBe(true);
    expect(game.abortNineTerminals("a", state.revision, false)).toBeUndefined();
    expect(game.view("b", []).abortiveDraw).toEqual({ reason: "nineTerminals", seat: 1 });
  });

  it.each([true, false])("applies four winds only when enabled: %s", (enabled) => {
    const game = riggedGame([[27], [27], [27], [27]], 7, [8, 9, 10], undefined, enabled);
    for (let seat = 0; seat < 4; seat++) {
      const owner = players[Math.floor(seat / 2)].id;
      const state = game.view(owner, []);
      expect(state.turn).toBe(seat);
      expect(game.discard(owner, state.seats[seat].hand!.indexOf(27), state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    expect(game.view("a", []).abortiveDraw).toEqual(enabled ? { reason: "fourWinds", seat: null } : null);
    expect(game.view("a", []).finished).toBe(enabled);
  });

  it("does not allow ron on the fourth matching wind after discarding that wind", () => {
    const waiting = [0, 0, 8, 9, 17, 18, 26, 28, 29, 30, 31, 32, 33];
    const game = riggedGame([[...waiting.slice(0, -1), 27], [27], [27], [27]], 33, [4, 5, 6], undefined, true);
    for (let seat = 0; seat < 4; seat++) {
      const owner = players[Math.floor(seat / 2)].id;
      const state = game.view(owner, []);
      expect(game.discard(owner, state.seats[seat].hand!.indexOf(27), state.revision, false)).toBeUndefined();
      if (seat < 3) passCalls(game);
    }
    expect(game.view("a", []).result).toBeNull();
    expect(game.view("a", []).abortiveDraw).toEqual({ reason: "fourWinds", seat: null });
  });

  it.each([true, false])("applies four riichi according to the setting: %s", (enabled) => {
    const pairs = (start: number) => Array.from({ length: 6 }, (_, index) => [start + index, start + index]).flat();
    const game = riggedGame([
      [...pairs(0), 6], [...pairs(9), 15], [...pairs(18), 24], [...pairs(27), 33],
    ], 7, [16, 25, 8], undefined, enabled);
    for (let seat = 0; seat < 4; seat++) {
      const owner = players[Math.floor(seat / 2)].id;
      const state = game.view(owner, []);
      expect(state.turn).toBe(seat);
      expect(state.riichiDiscards).toContain(13);
      expect(game.discard(owner, 13, state.revision, false, true)).toBeUndefined();
      passCalls(game);
    }
    expect(game.view("a", []).abortiveDraw).toEqual(enabled ? { reason: "fourRiichi", seat: null } : null);
    expect(game.view("a", []).finished).toBe(enabled);
  });

  it("prioritizes ron on the fourth riichi declaration", () => {
    const pairs = (start: number) => Array.from({ length: 6 }, (_, index) => [start + index, start + index]).flat();
    const game = riggedGame([
      [...pairs(0), 6], [...pairs(9), 15], [...pairs(18), 24], [...pairs(27), 33],
    ], 7, [16, 25, 6], undefined, true);
    for (let seat = 0; seat < 4; seat++) {
      const owner = players[Math.floor(seat / 2)].id;
      const state = game.view(owner, []);
      expect(game.discard(owner, 13, state.revision, false, true)).toBeUndefined();
      if (seat < 3) passCalls(game);
    }
    expect(game.view("a", []).finished).toBe(false);
    chooseCall(game, "a", 0, "ron");
    passCalls(game);
    expect(game.view("a", []).abortiveDraw).toBeNull();
    expect(game.view("a", []).result?.winners).toEqual([0]);
    expect(game.view("a", []).seats[3].riichi).toBe(false);
  });

  it("ends after a fourth kan by different seats and its replacement discard", () => {
    const dead = [31, 32, 33, 30, 34, 27, 13, 28, 22, 29, 9, 30, 8, 31];
    const game = riggedGame([[0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3], [3, 3, 3], [], []], 7, [], dead, true);
    for (const tile of [0, 1, 2]) {
      expect(game.kan("a", "ankan", tile, game.view("a", []).revision, false)).toBeUndefined();
      passCalls(game);
    }
    let view = game.view("a", []);
    expect(game.discard("a", view.seats[0].hand!.indexOf(3), view.revision, false)).toBeUndefined();
    chooseCall(game, "a", 1, "kan");
    passCalls(game);
    view = game.view("a", []);
    expect(view.finished).toBe(false);
    expect(view.seats[1].drawn).not.toBeNull();
    expect(game.discard("a", view.seats[1].hand!.length, view.revision, false)).toBeUndefined();
    passCalls(game);
    expect(game.view("a", []).abortiveDraw).toEqual({ reason: "fourKans", seat: null });
  });

  it("prioritizes ron on the fourth kan replacement discard", () => {
    const dead = [31, 32, 33, 30, 34, 27, 13, 28, 22, 29, 9, 30, 8, 31];
    const waiting = [9, 10, 11, 18, 19, 20, 21, 22, 23, 27, 27, 27, 30];
    const game = riggedGame([[0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3], [3, 3, 3], waiting, []], 7, [], dead, true);
    for (const tile of [0, 1, 2]) {
      expect(game.kan("a", "ankan", tile, game.view("a", []).revision, false)).toBeUndefined();
      passCalls(game);
    }
    let view = game.view("a", []);
    expect(game.discard("a", view.seats[0].hand!.indexOf(3), view.revision, false)).toBeUndefined();
    chooseCall(game, "a", 1, "kan");
    passCalls(game);
    view = game.view("a", []);
    expect(view.seats[1].drawn).toBe(30);
    expect(game.discard("a", view.seats[1].hand!.length, view.revision, false)).toBeUndefined();
    chooseCall(game, "b", 2, "ron");
    passCalls(game);
    expect(game.view("a", []).abortiveDraw).toBeNull();
    expect(game.view("a", []).result?.winners).toEqual([2]);
  });

  it("allows a replacement-tile tsumo after the fourth kan", () => {
    const dead = [31, 32, 33, 30, 34, 27, 13, 28, 22, 29, 9, 30, 8, 31];
    const game = riggedGame([[0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3], [3, 3, 3, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30], [], []], 7, [], dead, true);
    for (const tile of [0, 1, 2]) {
      expect(game.kan("a", "ankan", tile, game.view("a", []).revision, false)).toBeUndefined();
      passCalls(game);
    }
    let view = game.view("a", []);
    expect(game.discard("a", view.seats[0].hand!.indexOf(3), view.revision, false)).toBeUndefined();
    chooseCall(game, "a", 1, "kan");
    passCalls(game);
    view = game.view("a", []);
    expect(view.canTsumo).toBe(true);
    expect(game.tsumo("a", view.revision, false)).toBeUndefined();
    expect(game.view("b", []).abortiveDraw).toBeNull();
    expect(game.view("b", []).result?.kind).toBe("tsumo");
  });
});

describe("winning hands and riichi", () => {
  const ready = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 31];

  it("offers a separate open-riichi action only when the room setting is enabled", () => {
    const game = riggedGame([ready, [], [], []], 7);
    const room: Room = { id: "room", name: "Room", hostId: "a", players, spectators: [], mode: "combo", capacity: 2,
      settings: { ...M_LEAGUE_DEFAULTS } };
    const props = {
      room, player: players[0], game: game.view("a", []), connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
    };
    expect(renderToStaticMarkup(createElement(ComboScreen, props))).not.toContain(">オープン立直</button>");
    room.settings.openRiichi = true;
    expect(renderToStaticMarkup(createElement(ComboScreen, props))).toContain(">オープン立直</button>");
  });

  it("only permits open riichi when enabled and reveals the concealed hand, not later draws", () => {
    const disabled = riggedGame([ready, [], [], []], 7);
    expect(disabled.discard("a", 13, 0, false, true, true)).toBeDefined();
    expect(disabled.view("b", []).seats[0].revealed).toEqual([]);
    const game = riggedGame([ready, [], [], []], 7, [3, 6, 8, 2], undefined, false,
      { openRiichi: true, openRiichiYakuman: false });
    expect(game.discard("a", 13, 0, false, false, true)).toBeDefined();
    expect(game.discard("a", 13, 0, false, true, true)).toBeUndefined();
    let opponent = game.view("b", []);
    expect(opponent.seats[0].openRiichi).toBe(true);
    expect(opponent.seats[0].hand).toBeNull();
    expect(opponent.seats[0].revealed).toEqual(ready);
    const room: Room = { id: "room", name: "Room", hostId: "a", players, spectators: [], mode: "combo", capacity: 2,
      settings: { ...M_LEAGUE_DEFAULTS, openRiichi: true } };
    const html = renderToStaticMarkup(createElement(ComboScreen, {
      room, player: players[1], game: opponent, connected: true, error: "",
      onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {},
      onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
    }));
    expect(html).toContain('aria-label="東家の手牌（オープン立直）"');
    expect(html.match(/aria-label="東家 [^"]*（公開済み）"/g)).toHaveLength(13);
    passCalls(game);
    for (const owner of ["a", "b", "b"]) {
      const state = game.view(owner, []);
      expect(game.discard(owner, state.seats[state.turn].hand!.length, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    opponent = game.view("b", []);
    expect(opponent.turn).toBe(1);
    expect(opponent.seats[0].drawn).toBeNull();
    expect(opponent.seats[0].revealed).toEqual(ready);
    expect(opponent.seats[0].hasDrawn).toBe(false);
    expect(opponent.seats[0].discards).toHaveLength(2);
  });

  it.each([false, true])("applies open-riichi ron penalty only when configured: %s", (penalty) => {
    const game = riggedGame([ready, [31], [], []], 7, [3], undefined, false,
      { openRiichi: true, openRiichiYakuman: penalty });
    expect(game.discard("a", 13, 0, false, true, true)).toBeUndefined();
    passCalls(game);
    const next = game.view("a", []);
    expect(game.discard("a", next.seats[1].hand!.indexOf(31), next.revision, false)).toBeUndefined();
    chooseCall(game, "a", 0, "ron");
    passCalls(game);
    const score = game.view("a", []).scoring[0];
    if (penalty) {
      expect(score.points).toBe(48000);
      expect(score.yaku).toContainEqual({ name: "オープン立直への放銃", han: 13, yakuman: true });
    } else {
      expect(score.yaku).toContainEqual({ name: "オープン立直", han: 2, yakuman: false });
      expect(score.yaku.some((item) => item.name === "ダブル立直" || item.name === "立直")).toBe(false);
    }
  });

  it("does not apply the penalty to a player who already declared riichi", () => {
    const south = [3, 4, 5, 12, 13, 14, 21, 22, 23, 28, 28, 28, 30];
    const game = riggedGame([ready, south, [], []], 7, [8, 3, 4, 5, 31], undefined, false,
      { openRiichi: true, openRiichiYakuman: true });
    expect(game.discard("a", 13, 0, false, true, true)).toBeUndefined();
    passCalls(game);
    let view = game.view("a", []);
    expect(game.discard("a", 13, view.revision, false, true)).toBeUndefined();
    passCalls(game);
    for (let count = 0; count < 2; count++) {
      const owner = "b";
      view = game.view(owner, []);
      expect(game.discard(owner, view.seats[view.turn].hand!.length, view.revision, false)).toBeUndefined();
      if (count === 0) passCalls(game);
    }
    view = game.view("a", []);
    expect(view.calls?.options.some((option) => option.seat === 0)).toBe(true);
    chooseCall(game, "a", 0, "ron");
    passCalls(game);
    expect(game.view("a", []).scoring[0].yaku).toContainEqual({ name: "オープン立直", han: 2, yakuman: false });
  });

  it("recognizes standard, seven-pairs and thirteen-orphans hands, including red fives", () => {
    expect(isWinningHand([...ready, 31], 0)).toBe(true);
    expect(isWinningHand([0, 0, 1, 1, 2, 2, 3, 3, 4, 34, 5, 5, 6, 6], 0)).toBe(true);
    expect(isWinningHand([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33, 33], 0)).toBe(true);
    expect(isWinningHand([0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 31], 0)).toBe(false);
    expect(waitingTiles(ready, [])).toEqual([31]);
    expect(isWinningHand([0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27], 1)).toBe(true);
  });

  it("declares riichi atomically, enforces tenpai and restricts subsequent actions", () => {
    const game = riggedGame([ready, [27], [], []], 7, [3, 6, 8, 2]);
    expect(game.view("a", []).riichiDiscards).toContain(13);
    expect(game.discard("a", 0, 0, false, true)).toBeDefined();
    expect(game.discard("a", 13, 0, false, true)).toBeUndefined();
    expect(game.view("b", []).seats[0].riichi).toBe(true);
    expect(game.view("b", []).seats[0].riichiDiscard).toBe(0);
    passCalls(game);
    const south = game.view("a", []);
    expect(south.turn).toBe(1);
    expect(game.discard("a", south.seats[1].hand!.indexOf(27), south.revision, false)).toBeUndefined();
    expect(game.view("a", []).calls?.options.some((option) => option.seat === 0)).not.toBe(true);
    passCalls(game);
    for (let count = 0; count < 2; count++) {
      const state = game.view("b", []);
      expect(game.discard("b", state.seats[state.turn].hand!.length, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const turn = game.view("a", []);
    expect(turn.turn).toBe(1);
    expect(turn.seats[0].drawn).toBeNull();
    expect(turn.seats[0].discards).toHaveLength(2);
  });

  it("allows shape-valid tsumo but rejects unauthorized and invalid attempts", () => {
    const game = riggedGame([ready, [], [], []], 31);
    expect(game.view("a", []).canTsumo).toBe(true);
    expect(game.tsumo("b", 0, false)).toBeDefined();
    expect(game.tsumo("a", 1, false)).toBeDefined();
    expect(game.tsumo("a", 0, true)).toBeDefined();
    expect(game.tsumo("a", 0, false)).toBeUndefined();
    const result = game.view("b", []);
    expect(result.result).toEqual({ kind: "tsumo", winners: [0], from: null, tile: 31 });
    expect(result.finished).toBe(true);
    expect(result.seats[0].hand).toEqual(ready);
    expect(result.seats[0].drawn).toBe(31);
    expect(result.seats[1].hand).toBeNull();
  });

  it("prioritizes ron over pon and supports a partner's discard", () => {
    const game = riggedGame([[31], ready, [31, 31], []], 7);
    const index = game.view("a", []).seats[0].hand!.indexOf(31);
    expect(game.discard("a", index, 0, false)).toBeUndefined();
    chooseCall(game, "b", 2, "pon");
    chooseCall(game, "a", 1, "ron");
    const result = game.view("b", []);
    expect(result.finished).toBe(true);
    expect(result.result).toEqual({ kind: "ron", winners: [1], from: 0, tile: 31 });
    expect(result.seats[1].hand).toEqual(ready);
    expect(result.seats[1].revealed).toEqual([...ready, 31]);
    expect(result.seats[2].melds).toEqual([]);
    expect(gameSounds({ ...result, revision: result.revision - 1 }, result)).toEqual(["ron"]);
  });

  it("accepts simultaneous ron from both eligible seats", () => {
    const other = [3, 4, 5, 12, 13, 14, 21, 22, 23, 28, 28, 28, 31];
    const game = riggedGame([[31], ready, other, []], 7);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(31), 0, false)).toBeUndefined();
    chooseCall(game, "a", 1, "ron");
    chooseCall(game, "b", 2, "ron");
    expect(game.view("a", []).result).toEqual({ kind: "ron", winners: [1, 2], from: 0, tile: 31 });
    expect(game.view("a", []).seats[2].hand).toEqual(other);
  });

  it("applies head hane when configured", () => {
    const other = [3, 4, 5, 12, 13, 14, 21, 22, 23, 28, 28, 28, 31];
    const game = riggedGame([[31], ready, other, []], 7, [], undefined, false,
      { openRiichi: false, openRiichiYakuman: false, simultaneousWin: "head" });
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(31), 0, false)).toBeUndefined();
    chooseCall(game, "a", 1, "ron");
    chooseCall(game, "b", 2, "ron");
    expect(game.view("a", []).result).toEqual({ kind: "ron", winners: [1], from: 0, tile: 31 });
  });

  it("allows ron on the final discarded tile", () => {
    const pool = Array.from({ length: 136 }, (_, index) => {
      const type = Math.floor(index / 4);
      const red = [4, 13, 22].indexOf(type);
      return red >= 0 && index % 4 === 0 ? RED_FIVES[red] : type;
    });
    for (const tile of [...ready, 7, 31]) pool.splice(pool.indexOf(tile), 1);
    const hands = [ready, ...Array.from({ length: 3 }, () => Array.from({ length: 13 }, () => pool.pop()!))];
    const game = riggedGame(hands, 7, [...pool.slice(14), 31]);
    for (let count = 0; count < 69; count++) {
      const state = game.view("a", []);
      const owner = players[Math.floor(state.turn / 2)].id;
      const own = game.view(owner, []);
      expect(game.discard(owner, own.seats[state.turn].hand!.length, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const last = game.view("a", []);
    expect(last.turn).toBe(1);
    expect(last.remainingTiles).toBe(0);
    expect(last.seats[1].drawn).toBe(31);
    expect(game.discard("a", last.seats[1].hand!.length, last.revision, false)).toBeUndefined();
    expect(game.view("a", []).finished).toBe(false);
    chooseCall(game, "a", 0, "ron");
    passCalls(game);
    expect(game.view("a", []).result).toEqual({ kind: "ron", winners: [0], from: 1, tile: 31 });
  });

  it("cancels riichi when the declaration discard is won", () => {
    const other = [8, 8, 8, 9, 10, 11, 18, 19, 20, 28, 28, 28, 7];
    const game = riggedGame([ready, other, [], []], 7);
    expect(game.discard("a", 13, 0, false, true)).toBeUndefined();
    chooseCall(game, "a", 1, "ron");
    passCalls(game);
    expect(game.view("a", []).seats[0].riichi).toBe(false);
  });

  it.each([
    [[0, 0, 0, 9, 10, 11, 18, 19, 20, 27, 27, 27, 31], true],
    [[0, 0, 0, 1, 1, 1, 2, 2, 2, 9, 10, 11, 31], false],
  ])("restricts riichi ankan when the winning composition changes", (hand, allowed) => {
    const game = riggedGame([hand, [], [], []], 7, [3, 6, 8, 0]);
    expect(game.discard("a", 13, 0, false, true)).toBeUndefined();
    passCalls(game);
    for (let count = 0; count < 3; count++) {
      const state = game.view("a", []);
      const owner = players[Math.floor(state.turn / 2)].id;
      const own = game.view(owner, []);
      expect(game.discard(owner, own.seats[state.turn].hand!.length, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const view = game.view("a", []);
    if (allowed) {
      expect(view.turn).toBe(0);
      expect(view.selfKans.some((option) => option.kind === "ankan" && option.tile === 0)).toBe(true);
      expect(game.kan("a", "ankan", 0, view.revision, false)).toBeUndefined();
    } else {
      expect(view.turn).toBe(1);
      expect(view.seats[0].drawn).toBeNull();
      expect(view.seats[0].discards).toHaveLength(2);
      expect(game.kan("a", "ankan", 0, view.revision, false)).toBeDefined();
    }
  });
});

describe("combo calls", () => {
  const ronHand = [2, 3, 9, 10, 11, 18, 19, 20, 27, 27, 27, 28, 28];

  it("resolves pon immediately without waiting for a lower-priority chi", () => {
    const game = riggedGame([[4], [3, 5], [4, 34], []], 1);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    const stale = game.view("a", []);
    expect(stale.calls?.options[0].choices.some((choice) => choice.kind === "chi")).toBe(true);
    chooseCall(game, "b", 2, "pon");
    const result = game.view("a", []);
    expect(result.calls).toBeNull();
    expect(result.turn).toBe(2);
    expect(result.seats[2].melds[0].kind).toBe("pon");
    expect(game.respond("a", 1, 0, stale.revision, false)).toBeDefined();
  });

  it("resolves ron immediately without waiting for a lower-priority chi", () => {
    const game = riggedGame([[4], [3, 5], ronHand, []], 1);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    expect(game.view("a", []).calls?.options[0].choices.some((choice) => choice.kind === "chi")).toBe(true);
    chooseCall(game, "b", 2, "ron");
    expect(game.view("a", []).result).toMatchObject({ kind: "ron", winners: [2] });
    expect(game.view("a", []).calls).toBeNull();
  });

  it.each(["pass", "ron"] as const)("waits for a possible ron after pon and removes the overruled chi (%s)", (response) => {
    const game = riggedGame([[4], ronHand, [4, 34], []], 1);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    const initial = game.view("a", []).calls!.options[0].choices;
    expect(initial.some((choice) => choice.kind === "chi")).toBe(true);
    expect(initial.some((choice) => choice.kind === "ron")).toBe(true);
    chooseCall(game, "b", 2, "pon");
    const waiting = game.view("a", []);
    expect(waiting.calls?.options[0].choices.map((choice) => choice.kind)).toEqual(["ron"]);
    expect(waiting.finished).toBe(false);
    if (response === "ron") {
      chooseCall(game, "a", 1, "ron");
      expect(game.view("a", []).result).toMatchObject({ kind: "ron", winners: [1] });
    } else {
      expect(game.respond("a", 1, null, waiting.revision, false)).toBeUndefined();
      expect(game.view("a", []).calls).toBeNull();
      expect(game.view("a", []).seats[2].melds[0].kind).toBe("pon");
    }
  });

  it("waits for other possible ron declarations while cancelling chi", () => {
    const otherRonHand = [2, 3, 11, 12, 13, 20, 21, 22, 29, 29, 29, 30, 30];
    const game = riggedGame([[4], [3, 5], ronHand, otherRonHand], 1);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    chooseCall(game, "b", 2, "ron");
    expect(game.view("a", []).calls?.options).toEqual([]);
    expect(game.view("b", []).calls?.options.map((option) => option.seat)).toEqual([3]);
    chooseCall(game, "b", 3, "ron");
    expect(game.view("a", []).result).toMatchObject({ kind: "ron", winners: [2, 3] });
  });

  it("prioritizes pon over chi and preserves a red tile in the public meld", () => {
    const game = riggedGame([[4], [3, 5], [4, 34], []], 1);
    const index = game.view("a", []).seats[0].hand!.indexOf(4);
    expect(game.discard("a", index, 0, false)).toBeUndefined();
    expect(game.view("a", []).calls?.options.map((option) => option.seat)).toEqual([1]);
    expect(game.view("b", []).calls?.options.map((option) => option.seat)).toEqual([2]);
    chooseCall(game, "a", 1, "chi");
    const state = game.view("b", []);
    expect(game.respond("b", 2, 0, state.revision - 1, false)).toBeDefined();
    chooseCall(game, "b", 2, "pon");
    const result = game.view("a", []);
    expect(result.turn).toBe(2);
    expect(result.seats[0].discards).toEqual([]);
    expect(result.seats[2].melds[0]).toEqual({ kind: "pon", tiles: [4, 4, 34], from: 0, calledIndex: 1 });
    expect(result.seats[2].handCount).toBe(11);
    expect(result.seats[2].hasDrawn).toBe(false);
    expect(game.discard("b", 0, result.revision, false)).toBeUndefined();
  });

  it("lets a partner chi and rejects kuikae after the call", () => {
    const game = riggedGame([[4], [3, 5, 6, 4], [], []], 1);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    chooseCall(game, "a", 1, "chi");
    passCalls(game);
    const view = game.view("a", []);
    expect(view.turn).toBe(1);
    expect(view.seats[1].melds[0].kind).toBe("chi");
    expect(game.discard("a", view.seats[1].hand!.indexOf(4), view.revision, false)).toBeDefined();
    expect(game.discard("a", view.seats[1].hand!.indexOf(6), view.revision, false)).toBeUndefined();
  });

  it("offers red and normal chi choices and forbids swapping the called tile or its outside suji", () => {
    const game = riggedGame([[2], [2, 3, 4, 34, 5], [], []], 1);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(2), 0, false)).toBeUndefined();
    const view = game.view("a", []);
    const choices = view.calls!.options.find((option) => option.seat === 1)!.choices;
    const red = choices.findIndex((choice) => choice.kind === "chi" && choice.tiles.includes(34));
    expect(red).toBeGreaterThanOrEqual(0);
    expect(choices.some((choice) => choice.kind === "chi" && choice.tiles.includes(4))).toBe(true);
    expect(game.respond("a", 1, red, view.revision, false)).toBeUndefined();
    passCalls(game);
    const after = game.view("a", []);
    const hand = after.seats[1].hand!;
    expect(after.seats[1].melds[0].tiles).toContain(34);
    expect(game.discard("a", hand.indexOf(2), after.revision, false)).toBeDefined();
    expect(game.discard("a", hand.indexOf(5), after.revision, false)).toBeDefined();
    expect(game.discard("a", hand.indexOf(4), after.revision, false)).toBeUndefined();
  });

  it("allows open kan and draws a replacement tile", () => {
    const game = riggedGame([[4], [4, 4, 34], [], []], 1);
    const initial = game.view("a", []);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    chooseCall(game, "a", 1, "kan");
    passCalls(game);
    const view = game.view("a", []);
    expect(view.turn).toBe(1);
    expect(view.seats[1].melds[0].tiles).toEqual([4, 4, 4, 34]);
    expect(view.seats[1].hand).toHaveLength(10);
    expect(view.seats[1].drawn).not.toBeNull();
    expect(view.remainingTiles).toBe(initial.remainingTiles - 1);
    expect(view.doraIndicators).toHaveLength(2);
    expect(view.event).toEqual({ type: "call", drawn: true });
    expect(gameSounds({ ...view, revision: view.revision - 1 }, view)).toEqual(["call", "draw"]);
  });

  it("allows concealed kan and hides its outer tiles from opponents", () => {
    const game = riggedGame([[4, 4, 34], [], [], []], 4);
    expect(game.view("a", []).selfKans).toContainEqual({ kind: "ankan", tile: 4 });
    expect(game.kan("b", "ankan", 4, 0, false)).toBeDefined();
    expect(game.kan("a", "ankan", 4, 0, true)).toBeDefined();
    expect(game.kan("a", "ankan", 4, 0, false)).toBeUndefined();
    expect(game.view("a", []).seats[0].melds[0].tiles).toHaveLength(4);
    const hidden = game.view("b", []).seats[0].melds[0].tiles;
    expect(hidden[0]).toBeNull();
    expect(hidden[3]).toBeNull();
    expect(game.view("a", []).seats[0].drawn).not.toBeNull();
  });

  it("upgrades an earlier pon to an added kan after drawing the fourth tile", () => {
    const game = riggedGame([[4], [4, 34], [], []], 1, [2, 3, 5, 4]);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    chooseCall(game, "a", 1, "pon");
    passCalls(game);
    for (let turn = 0; turn < 4; turn++) {
      const state = game.view("a", []);
      const owner = players[Math.floor(state.turn / 2)].id;
      const hand = game.view(owner, []).seats[state.turn].hand!;
      const index = state.seats[state.turn].hasDrawn ? hand.length : 0;
      expect(game.discard(owner, index, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const view = game.view("a", []);
    expect(view.turn).toBe(1);
    expect(view.riichiDiscards).toEqual([]);
    expect(view.selfKans).toContainEqual({ kind: "kakan", tile: 4 });
    expect(game.kan("a", "kakan", 4, view.revision, false)).toBeUndefined();
    expect(game.view("a", []).seats[1].melds[0]).toEqual({ kind: "kakan", tiles: [4, 4, 34, 4], from: 0, calledIndex: 0 });
    expect(game.view("a", []).seats[1].drawn).not.toBeNull();
    expect(game.view("a", []).doraIndicators).toHaveLength(2);
  });

  it("offers ron before added kan and leaves the pon intact when robbed", () => {
    const waiting = [2, 3, 9, 10, 11, 18, 19, 20, 27, 27, 27, 28, 28];
    const game = riggedGame([[4], [4, 34], waiting, []], 8, [5, 6, 7, 4]);
    expect(game.discard("a", game.view("a", []).seats[0].hand!.indexOf(4), 0, false)).toBeUndefined();
    chooseCall(game, "a", 1, "pon");
    passCalls(game);
    for (let count = 0; count < 4; count++) {
      const state = game.view("a", []);
      const owner = players[Math.floor(state.turn / 2)].id;
      const hand = game.view(owner, []).seats[state.turn].hand!;
      expect(game.discard(owner, state.seats[state.turn].hasDrawn ? hand.length : 0, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const turn = game.view("a", []);
    const indicators = turn.doraIndicators;
    expect(game.kan("a", "kakan", 4, turn.revision, false)).toBeUndefined();
    expect(game.view("b", []).calls?.source).toBe("kan");
    expect(game.view("a", []).doraIndicators).toEqual(indicators);
    expect(game.view("a", []).remainingTiles).toBe(turn.remainingTiles);
    chooseCall(game, "b", 2, "ron");
    passCalls(game);
    const result = game.view("a", []);
    expect(result.result).toEqual({ kind: "ron", winners: [2], from: 1, tile: 4 });
    expect(result.seats[1].melds[0].kind).toBe("pon");
    expect(result.doraIndicators).toEqual(indicators);
  });

  it("permits thirteen-orphans ron on a concealed kan", () => {
    const orphans = [8, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const game = riggedGame([[0, 0, 0], [], orphans, []], 0);
    expect(game.kan("a", "ankan", 0, 0, false)).toBeUndefined();
    expect(game.view("b", []).calls?.source).toBe("kan");
    chooseCall(game, "b", 2, "ron");
    passCalls(game);
    expect(game.view("a", []).result).toEqual({ kind: "ron", winners: [2], from: 0, tile: 0 });
    expect(game.view("a", []).seats[0].melds).toEqual([]);
  });

  it("does not offer robbing a concealed kan while furiten", () => {
    const orphans = [8, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const game = riggedGame([[0, 0, 0], [], orphans, []], 0);
    game["seats"][2].missedRon = true;
    expect(game.kan("a", "ankan", 0, 0, false)).toBeUndefined();
    expect(game.view("b", []).calls).toBeNull();
    expect(game.view("a", []).seats[0].melds[0].kind).toBe("ankan");
  });

  it("treats a discarded red five as the same tile as a normal five for furiten", () => {
    const waiting = [2, 3, 9, 10, 11, 18, 19, 20, 27, 27, 27, 28, 28];
    const game = riggedGame([waiting, [], [], []], RED_FIVES[0], [4]);
    expect(game.discard("a", 13, 0, false)).toBeUndefined();
    passCalls(game);
    const view = game.view("a", []);
    expect(view.turn).toBe(1);
    expect(game.discard("a", 13, view.revision, false)).toBeUndefined();
    const calls = game.view("a", []).calls;
    expect(calls?.options.find((option) => option.seat === 0)?.choices.some((choice) => choice.kind === "ron") ?? false).toBe(false);
  });

  it("completes a concealed kan and draws after the ron opportunity is declined", () => {
    const orphans = [8, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const game = riggedGame([[0, 0, 0], [], orphans, []], 0);
    expect(game.kan("a", "ankan", 0, 0, false)).toBeUndefined();
    passCalls(game);
    const view = game.view("a", []);
    expect(view.finished).toBe(false);
    expect(view.seats[0].melds[0].kind).toBe("ankan");
    expect(view.seats[0].drawn).not.toBeNull();
    expect(view.event).toEqual({ type: "call", drawn: true });
  });
});

describe("combo sound effects", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("plays only for a new game or a confirmed discard, without replaying snapshots", () => {
    const game = new ComboGame(players, false, () => 0);
    const initial = game.view("a", []);
    expect(gameSounds(null, initial)).toEqual(["gameStart"]);
    expect(gameSounds(initial, game.view("a", ["b"]))).toEqual([]);
    game.discard("a", 13, 0, false);
    const next = game.view("a", []);
    expect(gameSounds(initial, next)).toEqual(["discard"]);
    expect(gameSounds(initial, { ...next, revision: 3 })).toEqual([]);
    expect(gameSounds(next, null)).toEqual([]);
    passCalls(game);
    for (let count = 1; count < 70; count++) {
      const state = game.view("a", []);
      game.discard(players[Math.floor(state.turn / 2)].id, 13, state.revision, false);
      passCalls(game);
    }
    const finished = game.view("a", []);
    expect(gameSounds({ ...finished, revision: finished.revision - 1 }, finished)).toEqual(["discard"]);
  });

  it("plays discard and draw sounds in sequence", () => {
    const played: string[] = [];
    const ended: (() => void)[] = [];
    const audioInstances: FakeAudio[] = [];
    class FakeAudio {
      volume = 1;
      constructor(private readonly url: string) { audioInstances.push(this); }
      addEventListener(_type: string, listener: () => void) { ended.push(listener); }
      play() { played.push(this.url); return Promise.resolve(); }
    }
    vi.stubGlobal("Audio", FakeAudio);
    saveAudioSettings({ bgm: 0.3, se: 0.42 });
    playSounds("discard", "draw");
    expect(played).toHaveLength(1);
    expect(played[0]).toContain("put_away.mp3");
    expect(audioInstances[0].volume).toBe(0.42);
    ended[0]();
    expect(played).toHaveLength(2);
    expect(played[1]).toContain("bring.mp3");
    expect(audioInstances[1].volume).toBe(0.42);
    saveAudioSettings({ bgm: 0.3, se: 1 });
  });
});

describe("dora tile mapping", () => {
  it("returns the tile type for the next dora", () => {
    expect(doraNext(34)).toBe(5);
    expect(doraNext(8)).toBe(0);
    expect(doraNext(30)).toBe(27);
    expect(doraNext(33)).toBe(31);
  });
});

describe("tile images", () => {
  const cases: [Suit, string, string][] = [
    ...Array.from("一二三四五六七八九", (value, index): [Suit, string, string] => ["man", value, `${index + 1}m.png`]),
    ...Array.from({ length: 9 }, (_, index): [Suit, string, string] => ["pin", String(index + 1), `${index + 1}p.png`]),
    ...Array.from({ length: 9 }, (_, index): [Suit, string, string] => ["sou", String(index + 1), `${index + 1}s.png`]),
    ["honor", "東", "p_ji_e_1.gif"], ["honor", "南", "p_ji_s_1.gif"],
    ["honor", "西", "p_ji_w_1.gif"], ["honor", "北", "p_ji_n_1.gif"],
    ["honor", "白", "p_no_1.gif"], ["honor", "發", "p_ji_h_1.gif"],
    ["honor", "中", "p_ji_c_1.gif"],
  ];

  it.each(cases)("renders %s %s using its tile image", (suit, value, filename) => {
    const markup = renderToStaticMarkup(createElement(TileFace, { tile: { suit, value, label: value } }));
    expect(markup).toContain(filename);
    expect(markup).toContain('alt=""');
    expect(markup).toContain('aria-hidden="true"');
    if (suit !== "honor") expect(markup).toContain('class="tile-image tile-image-suited"');
    else expect(markup).toContain('class="tile-image"');
  });

  it("rejects unknown tiles instead of rendering a broken image", () => {
    expect(() => renderToStaticMarkup(createElement(TileFace, { tile: { suit: "man", value: "十", label: "十萬" } }))).toThrow("Unknown tile");
  });

  it.each([
    ["man", "五", "red-5m.png"], ["pin", "5", "red-5p.png"], ["sou", "5", "red-5s.png"],
  ] as const)("renders the red %s five with its own image", (suit, value, filename) => {
    const markup = renderToStaticMarkup(createElement(TileFace, { tile: { suit, value, label: "赤五", red: true } }));
    expect(markup).toContain(filename);
    expect(markup).toContain('class="tile-image tile-image-suited"');
  });

  it("rejects red tiles other than suited fives", () => {
    expect(() => renderToStaticMarkup(createElement(TileFace, { tile: { suit: "honor", value: "東", label: "東", red: true } }))).toThrow("Unknown red tile");
    expect(() => renderToStaticMarkup(createElement(TileFace, { tile: { suit: "pin", value: "4", label: "四筒", red: true } }))).toThrow("Unknown red tile");
  });
});

describe("combo game", () => {
  it("reserves the dead wall, reveals indicators and draws kan replacements from it", () => {
    const deadTiles = [31, 32, 33, 30, 34, 27, 13, 28, 22, 29, 9, 30, 8, 31];
    const game = riggedGame([[0, 0, 0], [], [], []], 0, [], deadTiles);
    const initial = game.view("a", []);
    expect(initial.remainingTiles).toBe(69);
    expect(initial.doraIndicators).toEqual([34]);
    expect(game.view("b", []).doraIndicators).toEqual([34]);
    expect(game.kan("a", "ankan", 0, initial.revision, false)).toBeUndefined();
    passCalls(game);
    const after = game.view("a", []);
    expect(after.seats[0].drawn).toBe(31);
    expect(after.remainingTiles).toBe(68);
    expect(after.doraIndicators).toEqual([34, 13]);
    after.doraIndicators.push(1);
    expect(game.view("a", []).doraIndicators).toEqual([34, 13]);
  });

  it("supports four kans without drawing indicators or exhausting the dead wall", () => {
    const deadTiles = [3, 3, 7, 8, 34, 27, 13, 28, 22, 29, 9, 30, 8, 31];
    const game = riggedGame([[0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3], [], [], []], 3, [], deadTiles, true);
    for (const tile of [0, 1, 2, 3]) {
      const state = game.view("a", []);
      expect(game.kan("a", "ankan", tile, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const after = game.view("a", []);
    expect(after.doraIndicators).toEqual([34, 13, 22, 9, 8]);
    expect(after.remainingTiles).toBe(65);
    expect(after.selfKans).toEqual([]);
    for (let count = 0; count < 66; count++) {
      const state = game.view("a", []);
      const owner = players[Math.floor(state.turn / 2)].id;
      const hand = game.view(owner, []).seats[state.turn].hand!;
      expect(game.discard(owner, hand.length, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    expect(game.view("a", []).remainingTiles).toBe(0);
    expect(game.view("a", []).finished).toBe(true);
    expect(game.view("a", []).doraIndicators).toEqual([34, 13, 22, 9, 8]);
  });

  it("does not allow a kan after the last live-wall draw", () => {
    const game = riggedGame([[], [0, 0, 0, 0], [], []], 7);
    for (let count = 0; count < 69; count++) {
      const state = game.view("a", []);
      const owner = players[Math.floor(state.turn / 2)].id;
      const hand = game.view(owner, []).seats[state.turn].hand!;
      expect(game.discard(owner, hand.length, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const last = game.view("a", []);
    expect(last.turn).toBe(1);
    expect(last.remainingTiles).toBe(0);
    expect(last.seats[1].hand!.filter((tile) => tileType(tile) === 0)).toHaveLength(4);
    expect(last.selfKans).toEqual([]);
    expect(game.kan("a", "ankan", 0, last.revision, false)).toBeDefined();
  });

  it("deals four hands, hides the opponent's tiles and enforces adjacent seat turns", () => {
    const game = new ComboGame(players, false, () => 0);
    const alice = game.view("a", []);
    const bob = game.view("b", []);
    expect(alice.seats.map((seat) => seat.player.id)).toEqual(["a", "a", "b", "b"]);
    expect(alice.seats.map((seat) => seat.hand?.length ?? null)).toEqual([13, 13, null, null]);
    expect(bob.seats.map((seat) => seat.hand?.length ?? null)).toEqual([null, null, 13, 13]);
    expect(bob.seats[0].drawn).toBeNull();
    expect(alice.seats[0].drawn).not.toBeNull();
    expect(game.discard("b", 0, 0, false)).toBeDefined();
    expect(game.discard("a", 14, 0, false)).toBeDefined();
    expect(game.discard("a", 0, 1, false)).toBeDefined();
    expect(game.discard("a", 0, 0, true)).toBeDefined();
    const first = alice.seats[0].hand?.[0];
    expect(game.discard("a", 0, 0, false)).toBeUndefined();
    expect(game.view("a", []).seats[0].discards).toEqual([first]);
    passCalls(game);
    expect(game.view("a", []).turn).toBe(1);
    expect(game.discard("a", 13, game.view("a", []).revision, false)).toBeUndefined();
    passCalls(game);
    expect(game.view("a", []).turn).toBe(2);
    expect(game.discard("a", 0, game.view("a", []).revision, false)).toBeDefined();
    expect(game.discard("b", 13, game.view("b", []).revision, false)).toBeUndefined();
    passCalls(game);
    expect(game.view("b", []).turn).toBe(3);
  });

  it.each([false, true])("uses exactly four of each tile with red fives set to %s", (redFives) => {
    const game = new ComboGame(players, redFives, (limit) => limit - 1);
    for (let count = 0; count < 70; count++) {
      const state = game.view("a", []);
      const owner = players[Math.floor(state.turn / 2)].id;
      expect(game.discard(owner, 13, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const a = game.view("a", []);
    const b = game.view("b", []);
    expect(a.finished).toBe(true);
    expect(game.discard("a", 0, a.revision, false)).toBeDefined();
    const tiles = a.seats.flatMap((seat, index) => [
      ...(index < 2 ? seat.hand ?? [] : b.seats[index].hand ?? []),
      ...seat.discards,
    ]);
    expect(tiles).toHaveLength(122);
    tiles.push(...Array.from({ length: 14 }, (_, index) => Math.floor(index / 4)));
    expect(tiles).toHaveLength(136);
    for (let tile = 0; tile < 34; tile++) expect(tiles.filter((value) => tileType(value) === tile)).toHaveLength(4);
    for (const red of RED_FIVES) {
      expect(tiles.filter((value) => value === red)).toHaveLength(redFives ? 1 : 0);
      expect(tiles.filter((value) => value === tileType(red))).toHaveLength(redFives ? 3 : 4);
    }
    for (const seat of [...a.seats.slice(0, 2), ...b.seats.slice(2)]) {
      expect(seat.hand?.map(tileType)).toEqual([...seat.hand ?? []].map(tileType).sort((x, y) => x - y));
    }
  });

  it("preserves a red tile when discarding it from the hand", () => {
    const game = new ComboGame(players, true, (limit) => limit - 1);
    for (let count = 0; count < 3; count++) {
      const state = game.view("a", []);
      expect(game.discard(players[Math.floor(state.turn / 2)].id, 13, state.revision, false)).toBeUndefined();
      passCalls(game);
    }
    const hand = game.view("b", []).seats[3].hand;
    if (!hand) throw new Error("Expected the player's hand");
    const index = hand.indexOf(RED_FIVES[2]);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(game.discard("b", index, game.view("b", []).revision, false)).toBeUndefined();
    expect(game.view("a", []).seats[3].discards).toEqual([RED_FIVES[2]]);
    expect(game.view("b", []).seats[3].hand).not.toContain(RED_FIVES[2]);
  });
});

describe("combo room", () => {
  it.each([true, false])("passes the abortive-draw setting through the lobby: %s", (enabled) => {
    const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const moves = riggedShuffle([orphans, [], [], []], 1);
    const random = vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
      if (!(array instanceof Uint32Array)) throw new Error("Unexpected random buffer");
      const value = moves.shift();
      if (value === undefined) throw new Error("Missing shuffle move");
      array[0] = value;
      return array;
    });
    try {
      const lobby = new Lobby();
      lobby.register("a", "Alice");
      lobby.register("b", "Bob");
      lobby.create("a", "room", "Room", { ...M_LEAGUE_DEFAULTS, abortiveDraws: enabled }, "combo", 2, undefined);
      lobby.join("b", "room");
      expect(lobby.start("a")).toBeUndefined();
      expect(lobby.gameView("a")?.canAbortNineTerminals).toBe(enabled);
      expect(lobby.abortNineTerminals("b", 0)).toBeDefined();
      if (enabled) {
        lobby.disconnect("b");
        expect(lobby.abortNineTerminals("a", 0)).toBeDefined();
        lobby.restore("b");
        expect(lobby.abortNineTerminals("a", 0)).toBeUndefined();
        expect(lobby.gameView("b")?.abortiveDraw).toEqual({ reason: "nineTerminals", seat: 0 });
        expect(lobby.end("a")).toBeUndefined();
      } else {
        expect(lobby.abortNineTerminals("a", 0)).toBeDefined();
      }
    } finally {
      random.mockRestore();
    }
  });

  it.each([false, true])("applies the room's red fives setting (%s) to the game", (redFives) => {
    const lobby = new Lobby();
    lobby.register("a", "Alice");
    lobby.register("b", "Bob");
    lobby.create("a", "room", "Room", { ...M_LEAGUE_DEFAULTS, redFives }, "combo", 2, undefined);
    lobby.join("b", "room");
    expect(lobby.start("a")).toBeUndefined();
    for (let count = 0; count < 70; count++) {
      const state = lobby.gameView("a")!;
      expect(lobby.discard(players[Math.floor(state.turn / 2)].id, 13, state.revision)).toBeUndefined();
      while (lobby.gameView("a")!.calls) {
        const player = players.find(({ id }) => lobby.gameView(id)?.calls?.options.length);
        if (!player) throw new Error("Missing call decision");
        const view = lobby.gameView(player.id)!;
        expect(lobby.respond(player.id, view.calls!.options[0].seat, null, view.revision)).toBeUndefined();
      }
    }
    const a = lobby.gameView("a");
    const b = lobby.gameView("b");
    if (!a || !b) throw new Error("Expected both game views");
    const tiles = a.seats.flatMap((seat, index) => [
      ...(index < 2 ? seat.hand ?? [] : b.seats[index].hand ?? []),
      ...seat.discards,
    ]);
    for (const red of RED_FIVES) expect(tiles.filter((tile) => tile === red).length).toBeLessThanOrEqual(redFives ? 1 : 0);
  });

  it("starts only when the host and both players are present, pauses on disconnect and resumes", () => {
    const lobby = new Lobby();
    lobby.register("a", "Alice");
    lobby.register("b", "Bob");
    lobby.create("a", "room", "Room", M_LEAGUE_DEFAULTS, "combo", 2, undefined);
    expect(lobby.start("a")).toBeDefined();
    lobby.join("b", "room");
    expect(lobby.start("b")).toBeDefined();
    expect(lobby.start("a")).toBeUndefined();
    expect(lobby.start("a")).toBeDefined();
    expect(lobby.disconnect("b")).toBe(true);
    expect(lobby.gameView("a")?.disconnected).toEqual(["b"]);
    expect(lobby.discard("a", 13, 0)).toBeDefined();
    expect(lobby.restore("b")).toBe(true);
    expect(lobby.gameView("a")?.disconnected).toEqual([]);
    expect(lobby.discard("a", 13, 0)).toBeUndefined();
    lobby.leave("b");
    expect(lobby.gameView("a")).toBeNull();
    expect(lobby.snapshot()[0].playing).toBe(false);
  });

  describe("combo table", () => {
    it("shows both owned hands while keeping opposing hands hidden", () => {
      const game = new ComboGame(players, false, () => 0);
      const room: Room = {
        id: "room", name: "Room", hostId: "a", players, spectators: [],
        mode: "combo", capacity: 2, settings: { ...M_LEAGUE_DEFAULTS },
      };
      const screen = (id: "a" | "b") => renderToStaticMarkup(createElement(ComboScreen, {
        room, player: players[id === "a" ? 0 : 1], game: game.view(id, []),
        connected: true, error: "", onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {}, onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
      }));
      const alice = screen("a");
      const bob = screen("b");
      expect(alice).toContain('aria-label="東家から見た麻雀卓"');
      expect(alice).toContain('aria-label="ドラ表示牌"');
      expect(alice).toContain("残り 69 牌");
      expect(alice.indexOf('aria-label="ドラ表示牌"')).toBeGreaterThan(alice.indexOf('<aside class="game-sidebar"'));
      expect(alice).toContain("東家（手番）");
      expect(alice).toContain(">南家</button>");
      expect(alice.match(/class="game-tile hand-tile/g)).toHaveLength(14);
      expect(alice).toContain('class="combo-side-hand combo-side-hand-right" aria-label="南家の手牌"');
      expect(alice).toContain('aria-label="西家の手牌は非表示"');
      expect(alice).toContain('aria-label="北家の手牌は非表示"');
      expect(alice).toContain('aria-label="東家の視点に切り替え" aria-pressed="true"');
      expect(alice).toContain('aria-label="南家の視点に切り替え" aria-pressed="false"');
      expect(alice).not.toContain('aria-label="西家の視点に切り替え"');
      expect(alice.match(/class="game-tile combo-side-tile /g)).toHaveLength(13);
      expect(alice).not.toContain('aria-label="西家から見た麻雀卓"');
      expect(bob).toContain('aria-label="西家から見た麻雀卓"');
      expect(bob).toContain(">北家</button>");
      expect(bob.match(/class="game-tile hand-tile/g)).toHaveLength(13);
      expect(bob).toContain('class="combo-side-hand combo-side-hand-right" aria-label="北家の手牌"');
      expect(bob).toContain('aria-label="東家の手牌は非表示"');
      expect(bob).toContain('aria-label="南家の手牌は非表示"');
      expect(bob).toContain('aria-label="西家の視点に切り替え" aria-pressed="true"');
      expect(bob).toContain('aria-label="北家の視点に切り替え" aria-pressed="false"');
      expect(bob).not.toContain('aria-label="東家の視点に切り替え"');
      expect(bob).not.toContain('aria-label="東家から見た麻雀卓"');
      game.discard("a", 13, 0, false);
      passCalls(game);
      expect(screen("a")).toContain('class="combo-side-hand combo-side-hand-left" aria-label="東家の手牌"');
    });

    it("shows red fives in the hand, partner hand and discards with distinct labels", () => {
      const game = new ComboGame(players, false, () => 0);
      const view = game.view("a", []);
      const hand = view.seats[0].hand;
      const partnerHand = view.seats[1].hand;
      if (!hand || !partnerHand) throw new Error("Expected both owned hands");
      view.seats[0].hand = [RED_FIVES[0], ...hand.slice(1)];
      view.seats[0].drawn = RED_FIVES[1];
      view.seats[1].hand = [RED_FIVES[2], ...partnerHand.slice(1)];
      view.seats[2].discards = [...RED_FIVES];
      const room: Room = {
        id: "room", name: "Room", hostId: "a", players, spectators: [],
        mode: "combo", capacity: 2, settings: { ...M_LEAGUE_DEFAULTS },
      };
      const html = renderToStaticMarkup(createElement(ComboScreen, {
        room, player: players[0], game: view, connected: true, error: "",
        onDiscard: () => {}, onCall: () => {}, onKan: () => {}, onKita: () => {}, onTsumo: () => {}, onAbortNineTerminals: () => {}, onLeave: () => {}, onEnd: () => {},
      }));
      expect(html).toContain('aria-label="東家 赤五萬を捨てる"');
      expect(html).toContain('aria-label="東家 ツモ牌 赤五筒を捨てる"');
      expect(html).toContain('aria-label="赤五索"');
      expect(html).toContain('aria-label="赤五萬"');
      expect(html).toContain('aria-label="赤五筒"');
      expect(html.match(/red-5m\.png/g)).toHaveLength(2);
      expect(html.match(/red-5p\.png/g)).toHaveLength(2);
      expect(html.match(/red-5s\.png/g)).toHaveLength(2);
    });
  });

  it("removes a disconnected player when the other player exits the game", () => {
    const lobby = new Lobby();
    lobby.register("a", "Alice");
    lobby.register("b", "Bob");
    lobby.create("a", "room", "Room", M_LEAGUE_DEFAULTS, "combo", 2, undefined);
    lobby.join("b", "room");
    lobby.start("a");
    lobby.disconnect("b");
    lobby.leave("a");
    expect(lobby.snapshot()).toEqual([]);
    expect(lobby.hasPlayer("b")).toBe(false);
    expect(lobby.restore("b")).toBe(false);
  });
});
