import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StackGame } from "../../server/src/stack";
import { tileType } from "../../server/src/hand";
import { Lobby, type Room } from "../../server/src/lobby";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";
import StackScreen from "./StackScreen";

const players = Array.from({ length: 4 }, (_, index) => ({ id: String(index), name: `Player ${index}` }));

describe("hand-stacked walls", () => {
  it.each([3, 4])("distributes exactly the correct tiles for %i players", (count) => {
    const game = new StackGame(players.slice(0, count), true, () => 1000, () => 0);
    const views = players.slice(0, count).map((player) => game.view(player.id, []));
    const tiles = views.flatMap((view) => view.tiles);
    expect(views.every((view) => view.columns === (count === 3 ? 18 : 17))).toBe(true);
    expect(tiles).toHaveLength(count === 3 ? 108 : 136);
    for (let tile = 0; tile < 34; tile++) {
      expect(tiles.filter((value) => tileType(value) === tile)).toHaveLength(count === 3 && tile >= 1 && tile <= 7 ? 0 : 4);
    }
    expect(tiles.filter((tile) => tile >= 34)).toHaveLength(count === 3 ? 2 : 3);
    expect(views[0].walls.flat().every((value) => value === true)).toBe(true);
    expect(views[0].deadline).toBe(31000);
  });

  it("validates swaps and confirmation without exposing another player's wall", () => {
    const game = new StackGame(players, false, () => 0, (limit) => limit - 1);
    const before = game.view("0", []);
    expect(game.swap("0", 0, 4, 1, false)).toBeDefined();
    expect(game.swap("0", 0, 99, 0, false)).toBeDefined();
    expect(game.swap("0", 0, 4, 0, true)).toBeDefined();
    expect(game.swap("unknown", 0, 4, 0, false)).toBeDefined();
    expect(game.swap("0", 0, 4, 0, false)).toBeUndefined();
    const after = game.view("0", []);
    expect(after.tiles[0]).toBe(before.tiles[4]);
    expect(after.tiles[4]).toBe(before.tiles[0]);
    expect(game.view("1", []).revision).toBe(0);
    expect(game.confirm("0", 0, false)).toBeDefined();
    expect(game.confirm("0", 1, false)).toBeUndefined();
    expect(game.swap("0", 0, 1, 2, false)).toBeDefined();
    for (const player of players.slice(1)) expect(game.confirm(player.id, 0, false)).toBeUndefined();
    expect(game.view("1", []).phase).toBe("dealing");
    expect(game.view("0", []).tiles).toEqual([]);
  });

  it("fixes the current arrangement at 30 seconds even while disconnected", () => {
    let now = 0;
    const game = new StackGame(players.slice(0, 3), false, () => now, () => 0);
    expect(game.swap("0", 0, 1, 0, false)).toBeUndefined();
    const tiles = game.view("0", []).tiles;
    now = 29999;
    expect(game.view("1", ["0"]).phase).toBe("stacking");
    now = 30000;
    expect(game.swap("0", 0, 1, 1, false)).toBeDefined();
    expect(game.view("0", ["1"])).toMatchObject({ phase: "dealing", tiles: [], disconnected: ["1"] });
    expect(tiles).toHaveLength(36);
  });

  it.each([3, 4])("rolls dice and deals from the chosen wall in order for %i players", (count) => {
    let now = 0;
    const game = new StackGame(players.slice(0, count), true, () => now, () => 0);
    const original = players.slice(0, count).map((player) => game.view(player.id, []).tiles);
    expect(game.swap("0", 0, 1, 0, false)).toBeUndefined();
    [original[0][0], original[0][1]] = [original[0][1], original[0][0]];
    for (let seat = 0; seat < count; seat++) expect(game.confirm(String(seat), seat === 0 ? 1 : 0, false)).toBeUndefined();
    let view = game.view("0", []);
    expect(view.phase).toBe("dealing");
    expect(view.dice).toEqual([1, 1]);
    expect(view.opening).toEqual({ seat: 1, column: view.columns - 3 });
    expect(view.handCounts).toEqual(Array(count).fill(0));
    const col = view.columns - 3;
    now = 800;
    view = game.view("0", []);
    expect(view.hand).toEqual([original[1][col], original[1][view.columns + col], original[1][col - 1], original[1][view.columns + col - 1]].sort((a, b) => tileType(a) - tileType(b) || a - b));
    expect(view.walls[1].filter((present) => !present)).toHaveLength(4);
    const observer = game.view("1", []);
    expect(observer.hand).toEqual([]);
    expect(observer.knownHands[0]).toEqual({ tiles: view.hand, hiddenCount: 0 });
    expect(game.view("2", []).knownHands[0]).toEqual({ tiles: [], hiddenCount: 4 });
    expect(view.knownHands[0]).toBeNull();
    expect(game.view("1", []).tiles).toEqual([]);
    now = count * 3 * 800;
    view = game.view("0", []);
    expect(view.handCounts).toEqual(Array(count).fill(12));
    expect(view.walls.flat().filter((present) => !present)).toHaveLength(count * 12);
    now = count * 4 * 800;
    view = game.view("0", []);
    expect(view.phase).toBe("dealt");
    expect(view.handCounts).toEqual([14, ...Array(count - 1).fill(13)]);
    expect(view.walls.flat().filter(Boolean)).toHaveLength(count * view.columns * 2 - (count * 13 + 1));
    const dealt = players.slice(0, count).flatMap((player) => game.view(player.id, []).hand);
    const remaining = view.walls.flatMap((wall, seat) => wall.flatMap((present, index) => present ? [original[seat][index]] : []));
    for (let tile = 0; tile < 34; tile++) {
      expect([...dealt, ...remaining].filter((value) => tileType(value) === tile)).toHaveLength(count === 3 && tile >= 1 && tile <= 7 ? 0 : 4);
    }
    expect(game.view("1", []).hand).toHaveLength(13);
    expect(game.view("1", [])).not.toHaveProperty("hands");
  });

  it("deals only after the deadline and maintains the same dice across snapshots", () => {
    let now = 0;
    const game = new StackGame(players.slice(0, 3), false, () => now, (limit) => limit - 1);
    now = 30_000;
    expect(game.view("0", []).dice).toEqual([6, 6]);
    expect(game.view("0", []).opening).toEqual({ seat: 2, column: 5 });
    now += 800;
    expect(game.view("1", []).handCounts).toEqual([4, 0, 0]);
    now += 800 * 11;
    expect(game.view("2", []).phase).toBe("dealt");
    expect(game.view("0", []).dice).toEqual([6, 6]);
  });

  it("deals the dealer's final first and third tiles, then the other players' tiles", () => {
    let now = 0;
    const game = new StackGame(players, false, () => now, (limit) => limit - 1);
    const walls = players.map((player) => game.view(player.id, []).tiles);
    players.forEach((player) => expect(game.confirm(player.id, 0, false)).toBeUndefined());
    const initial = game.view("0", []);
    const start = initial.opening!;
    const order: number[] = [];
    for (let offset = 0; offset < 4; offset++) {
      const seat = (start.seat + offset) % 4;
      for (let column = offset === 0 ? start.column : 16; column >= 0; column--) {
        order.push(walls[seat][column], walls[seat][17 + column]);
      }
    }
    for (let column = 16; column > start.column; column--) order.push(walls[start.seat][column], walls[start.seat][17 + column]);
    now = 12 * 800;
    const before = players.map((player) => game.view(player.id, []).hand);
    now += 4 * 800;
    const sort = (tiles: number[]) => tiles.sort((a, b) => tileType(a) - tileType(b) || a - b);
    expect(game.view("0", []).hand).toEqual(sort([...before[0], order[48], order[50]]));
    expect(game.view("1", []).hand).toEqual(sort([...before[1], order[49]]));
    expect(game.view("2", []).hand).toEqual(sort([...before[2], order[51]]));
    expect(game.view("3", []).hand).toEqual(sort([...before[3], order[52]]));
  });

  it.each([3, 4])("reveals only tiles from each observer's wall after dealing for %i players", (count) => {
    let now = 0;
    const game = new StackGame(players.slice(0, count), true, () => now, () => 0);
    const walls = players.slice(0, count).map((player) => game.view(player.id, []).tiles);
    players.slice(0, count).forEach((player) => expect(game.confirm(player.id, 0, false)).toBeUndefined());
    const initial = game.view("0", []);
    const sourceOrder: { seat: number; tile: number }[] = [];
    for (let offset = 0; offset < count; offset++) {
      const seat = (initial.opening!.seat + offset) % count;
      const start = offset === 0 ? initial.opening!.column : initial.columns - 1;
      for (let column = start; column >= 0; column--) {
        sourceOrder.push({ seat, tile: walls[seat][column] }, { seat, tile: walls[seat][initial.columns + column] });
      }
    }
    for (let column = initial.columns - 1; column > initial.opening!.column; column--) {
      const seat = initial.opening!.seat;
      sourceOrder.push({ seat, tile: walls[seat][column] }, { seat, tile: walls[seat][initial.columns + column] });
    }
    const dealt: { seat: number; tile: number }[][] = players.slice(0, count).map(() => []);
    for (let step = 0; step < count * 4; step++) {
      const owner = step % count;
      const last = step >= count * 3;
      const amount = last ? (owner === 0 ? 2 : 1) : 4;
      for (let i = 0; i < amount; i++) dealt[owner].push(sourceOrder.splice(last && owner === 0 && i === 1 ? 1 : 0, 1)[0]);
    }
    now = count * 4 * 800;
    for (let observer = 0; observer < count; observer++) {
      const view = game.view(String(observer), []);
      for (let owner = 0; owner < count; owner++) {
        if (observer === owner) {
          expect(view.knownHands[owner]).toBeNull();
          continue;
        }
        const tiles = dealt[owner].filter((source) => source.seat === observer).map((source) => source.tile)
          .sort((a, b) => tileType(a) - tileType(b) || a - b);
        expect(view.knownHands[owner]).toEqual({ tiles, hiddenCount: dealt[owner].length - tiles.length });
      }
    }
    const view = game.view("0", []);
    view.knownHands[1]!.tiles.push(99);
    expect(game.view("0", []).knownHands[1]!.tiles).not.toContain(99);
  });

  it("starts from a full room and keeps the game across disconnects", () => {
    vi.useFakeTimers();
    try {
      const lobby = new Lobby();
      for (const player of players.slice(0, 3)) lobby.register(player.id, player.name);
      lobby.create("0", "room", "Room", M_LEAGUE_DEFAULTS, "stack", 3, undefined);
      lobby.join("1", "room");
      expect(lobby.start("0")).toBeDefined();
      lobby.join("2", "room");
      expect(lobby.start("1")).toBeDefined();
      expect(lobby.start("0")).toBeUndefined();
      expect(lobby.gameView("0")).toBeNull();
      expect(lobby.stackView("0")?.columns).toBe(18);
      expect(lobby.disconnect("1")).toBe(true);
      expect(lobby.swapStack("0", 0, 1, 0)).toBeDefined();
      expect(lobby.restore("1")).toBe(true);
      expect(lobby.swapStack("0", 0, 1, 0)).toBeUndefined();
      expect(lobby.confirmStack("0", 1)).toBeUndefined();
      expect(lobby.confirmStack("1", 0)).toBeUndefined();
      expect(lobby.confirmStack("2", 0)).toBeUndefined();
      expect(lobby.end("0")).toBeDefined();
      vi.advanceTimersByTime(3 * 4 * 800);
      expect(lobby.end("1")).toBeDefined();
      expect(lobby.end("0")).toBeUndefined();
      expect(lobby.stackView("0")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders two rows with face-up own tiles and cropped backs for opponents", () => {
    const game = new StackGame(players.slice(0, 3), true, () => Date.now(), () => 0);
    const room: Room = { id: "room", name: "Room", hostId: "0", players: players.slice(0, 3), spectators: [], mode: "stack", capacity: 3, settings: { ...M_LEAGUE_DEFAULTS } };
    const html = renderToStaticMarkup(createElement(StackScreen, {
      room, player: players[0], stack: game.view("0", []), connected: true, error: "",
      onSwap: () => {}, onConfirm: () => {}, onTick: () => {}, onLeave: () => {}, onEnd: () => {},
    }));
    expect(html.match(/class="stack-back"/g)).toHaveLength(72);
    expect(html.match(/class="game-tile stack-tile"/g)).toHaveLength(36);
    expect(html).toContain("reversed.png");
    expect(html).toContain("18枚 × 2段");
    expect(html).toContain("山を確定");
  });

  it("renders the table, known opponent tiles, hidden tiles and remaining walls after dealing", () => {
    let now = 0;
    const game = new StackGame(players.slice(0, 3), false, () => now, () => 0);
    players.slice(0, 3).forEach((player) => game.confirm(player.id, 0, false));
    now = 3 * 4 * 800;
    const room: Room = { id: "room", name: "Room", hostId: "0", players: players.slice(0, 3), spectators: [], mode: "stack", capacity: 3, settings: { ...M_LEAGUE_DEFAULTS } };
    const view = game.view("1", []);
    const html = renderToStaticMarkup(createElement(StackScreen, {
      room, player: players[1], stack: view, connected: true, error: "",
      onSwap: () => {}, onConfirm: () => {}, onTick: () => {}, onLeave: () => {}, onEnd: () => {},
    }));
    expect(html).toContain("サイコロ");
    expect(html).toContain("1・1");
    expect(html).toContain("配牌が完了しました");
    expect(html).toContain('class="board-player player-left"');
    expect(html).toContain('class="board-player player-bottom"');
    expect(html).toContain('class="board-player player-right"');
    expect(html).toContain('class="board-player player-top sanma-empty-seat"');
    expect(html).toContain('aria-label="空席"');
    expect(html).toContain('aria-label="南家から見た麻雀卓"');
    expect(html).toContain('aria-label="南家の手牌"');
    expect(html).toContain('aria-label="東家の手牌"');
    expect(html).toContain('aria-label="西家の手牌"');
    expect(html.match(/class="stack-back"/g)).toHaveLength(64);
    expect(html.match(/class="game-tile stack-wall-tile"/g)?.length ?? 0).toBeGreaterThan(0);
    expect(html.match(/class="game-tile hand-tile stack-own-tile"/g)).toHaveLength(13);
    const known = view.knownHands.filter((hand) => hand !== null);
    expect(html.match(/class="game-tile stack-board-tile"/g)).toHaveLength(known.reduce((sum, hand) => sum + hand.tiles.length, 0));
    expect(html.match(/class="stack-board-back"/g)).toHaveLength(known.reduce((sum, hand) => sum + hand.hiddenCount, 0));
    expect(html).toContain("（自分の山から）");
    expect(html).not.toContain('class="game-tile stack-tile"');
  });

  it.each([3, 4])("places all players around the board from each viewpoint with %i players", (count) => {
    let now = 0;
    const game = new StackGame(players.slice(0, count), false, () => now, () => 0);
    players.slice(0, count).forEach((player) => game.confirm(player.id, 0, false));
    now = count * 4 * 800;
    const room: Room = { id: "room", name: "Room", hostId: "0", players: players.slice(0, count), spectators: [], mode: "stack", capacity: count, settings: { ...M_LEAGUE_DEFAULTS } };
    for (let seat = 0; seat < count; seat++) {
      const html = renderToStaticMarkup(createElement(StackScreen, {
        room, player: players[seat], stack: game.view(String(seat), []), connected: true, error: "",
        onSwap: () => {}, onConfirm: () => {}, onTick: () => {}, onLeave: () => {}, onEnd: () => {},
      }));
      for (const position of ["bottom", "right", "top", "left"]) {
        expect(html).toMatch(new RegExp(`class="board-player player-${position}(?: |")`));
      }
      expect(html.includes("sanma-empty-seat")).toBe(count === 3);
      expect(html.match(/class="stack-board-hand stack-board-hand-/g)).toHaveLength(count - 1);
    }
  });
});
